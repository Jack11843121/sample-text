import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { store, useAppState } from '../store'
import { renderChatMarkdown } from '../features/markdown'
import { clearChat, doAgentUndo, getChatMessages, isAgentAutoApprove, isAgentUndoable, isChatBusy, retryLastChat, sendAgentChat, setAgentAutoApprove, stopAgentChat, subscribeChat } from '../features/ai'
import { promptText } from '../features/prompt'
import type { AgentTask, Delegation, MemoryFact } from '@shared/types'

const api = window.sampleText

/** 把 AI 回答导出成 .md 文件 */
async function exportMarkdown(content: string): Promise<void> {
  try {
    const r = await api.saveDialog('sample-text-回答.md')
    if (r.canceled || !r.path) return
    await api.writeFile(r.path, content)
    store.notify('已导出 Markdown：' + (r.path.split(/[/\\]/).pop() ?? r.path))
  } catch (e) {
    store.notify('导出失败：' + String((e as Error)?.message ?? e), 5000)
  }
}

/** 把整个对话（你/AI 全部消息）拼接成 Markdown 导出 */
async function exportConversation(): Promise<void> {
  try {
    const msgs = getChatMessages()
    if (msgs.length === 0) {
      store.notify('暂无对话可导出', 3000)
      return
    }
    const md = msgs
      .map((m) => '## ' + (m.role === 'user' ? '你' : 'AI') + '\n\n' + (m.content ?? '') + (m.tools?.length ? '\n\n<details><summary>工具调用</summary>\n\n' + m.tools.map((t) => '- `' + t.name + '`').join('\n') + '\n</details>' : ''))
      .join('\n\n---\n\n')
    const r = await api.saveDialog('sample-text-对话.md')
    if (r.canceled || !r.path) return
    await api.writeFile(r.path, md)
    store.notify('已导出对话：' + (r.path.split(/[/\\]/).pop() ?? r.path))
  } catch (e) {
    store.notify('导出失败：' + String((e as Error)?.message ?? e), 5000)
  }
}

let tick = 0
function useChat(): number {
  return useSyncExternalStore(
    (l) =>
      subscribeChat(() => {
        tick += 1
        l()
      }),
    () => tick
  )
}

type ToolboxTab = 'memory' | 'tasks' | 'deleg' | 'sync'

export function AiChatPanel() {
  const state = useAppState()
  useChat()
  const [input, setInput] = useState('')
  const [panelHeight, setPanelHeight] = useState(320)
  const bodyRef = useRef<HTMLDivElement>(null)
  const stickBottom = useRef(true)
  const [showToolbox, setShowToolbox] = useState(false)
  const [toolboxTab, setToolboxTab] = useState<ToolboxTab>('memory')

  const [facts, setFacts] = useState<MemoryFact[]>([])
  const [memInput, setMemInput] = useState('')
  const [tasks, setTasks] = useState<AgentTask[]>([])
  const [delegs, setDelegs] = useState<Delegation[]>([])
  const [delegInput, setDelegInput] = useState('')
  const [delegInterval, setDelegInterval] = useState(0)
  const [expandedDeleg, setExpandedDeleg] = useState<string | null>(null)

  const messages = getChatMessages()
  const busy = isChatBusy()
  const undoable = isAgentUndoable()
  const auto = isAgentAutoApprove()

  // 消息更新（含流式逐字）时，若在底部则滚到底
  useEffect(() => {
    const el = bodyRef.current
    if (el && stickBottom.current) el.scrollTop = el.scrollHeight
  }, [messages])

  useEffect(() => {
    if (state.ui.aiChatOpen) {
      stickBottom.current = true
      requestAnimationFrame(() => {
        const el = bodyRef.current
        if (el) el.scrollTop = el.scrollHeight
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ui.aiChatOpen])

  // 打开工具箱时加载数据
  useEffect(() => {
    if (showToolbox) loadToolbox()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showToolbox])

  function loadToolbox(): void {
    void api.memoryList().then(setFacts).catch(() => {})
    void api.listAgentTasks().then(setTasks).catch(() => {})
    void api.listDelegations().then(setDelegs).catch(() => {})
  }

  function onScroll(): void {
    const el = bodyRef.current
    if (!el) return
    stickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }

  if (!state.ui.aiChatOpen) return null

  function send(): void {
    if (!input.trim() || busy) return
    stickBottom.current = true
    sendAgentChat(input)
    setInput('')
  }

  async function doSyncExport(): Promise<void> {
    const pass = await promptText('设置一个同步密码（用于加密导出，务必记住它）：')
    if (!pass) return
    try {
      const blob = await api.exportSync(pass)
      const dest = await api.saveDialog('sample-text-sync.txt')
      if (dest.canceled || !dest.path) return
      await api.writeFile(dest.path, blob)
      store.notify('已导出加密备份 → 请上传到云盘', 8000)
    } catch (e) {
      store.notify('导出失败：' + String((e as Error)?.message ?? e), 6000)
    }
  }
  async function doSyncImport(): Promise<void> {
    const r = await api.openDialog()
    if (r.canceled || !r.paths?.length) return
    const pass = await promptText('输入同步密码：')
    if (!pass) return
    try {
      const file = await api.readFile(r.paths[0])
      const res = await api.importSync(pass, file.content)
      store.notify('已恢复：记忆 ' + res.memory + ' 条 · 任务 ' + res.tasks + ' 条 · 对话 ' + res.history + ' 条', 8000)
      loadToolbox()
    } catch (e) {
      store.notify('导入失败：' + String((e as Error)?.message ?? e), 6000)
    }
  }

  const toolboxTabs: { id: ToolboxTab; label: string }[] = [
    { id: 'memory', label: '记忆' },
    { id: 'tasks', label: '任务' },
    { id: 'deleg', label: '委派' },
    { id: 'sync', label: '同步' }
  ]

  return (
    <div className="ai-chat" style={{ height: panelHeight }}>
      <div
        className="ai-chat-resizer"
        title="拖动调整高度"
        onMouseDown={(e) => {
          e.preventDefault()
          const startY = e.clientY
          const startH = panelHeight
          const onMove = (ev: MouseEvent) => {
            const dy = startY - ev.clientY
            setPanelHeight(Math.max(180, Math.min(620, startH + dy)))
          }
          const onUp = () => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
          }
          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
        }}
      />
      <div className="ai-chat-head">
        <div style={{ display: 'flex', gap: 6 }}>
          {undoable ? <button className="ai-chat-clear" onClick={() => void doAgentUndo()}>↩ 撤销改动</button> : null}
          <button className={auto ? 'ai-chat-clear ai-auto-on' : 'ai-chat-clear'} title="开启后 Agent 改文件/跑命令不再逐条询问（仍可撤销）" onClick={() => setAgentAutoApprove(!auto)}>
            {auto ? '⚡ 自动执行' : '🖐 要我审批'}
          </button>
          <button className="ai-chat-clear" onClick={() => setShowToolbox(!showToolbox)}>🧰 工具箱</button>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button className="ai-chat-clear" onClick={() => void exportConversation()} title="导出整个对话为 Markdown">⬇ 导出</button>
          <button className="ai-chat-clear" onClick={() => clearChat()}>清空</button>
          <button className="ai-close" onClick={() => store.setAiChatOpen(false)}>×</button>
        </div>
      </div>

      {showToolbox ? (
        <div className="ai-toolbox">
          <div className="am-tabs">
            <button className="am-tab am-back" title="返回 Agent 对话" onClick={() => setShowToolbox(false)}>← 返回 Agent</button>
            {toolboxTabs.map((t) => (
              <button key={t.id} className={toolboxTab === t.id ? 'am-tab active' : 'am-tab'} onClick={() => setToolboxTab(t.id)}>{t.label}</button>
            ))}
          </div>
          <div className="am-body">
            {toolboxTab === 'memory' ? (
              <>
                {facts.length === 0 ? <div className="ai-memory-empty">暂无记忆。Agent 对话时会自动记下你的偏好。</div> : facts.slice(0, 200).map((f) => (
                  <div key={f.id} className="ai-memory-item">
                    <span className="ai-memory-text">{f.text}</span>
                    <button className="ai-close" onClick={() => void api.memoryRemove(f.id).then(loadToolbox)}>×</button>
                  </div>
                ))}
                {facts.length > 200 ? <div className="ai-memory-empty" style={{ textAlign: 'center' }}>…共 {facts.length} 条，仅显示最近 200 条</div> : null}
                <div className="am-inputrow">
                  <input className="ai-input" placeholder="添加一条记忆，回车保存…" value={memInput}
                    onChange={(e) => setMemInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && memInput.trim()) { void api.memoryAdd(memInput.trim()).then(() => { setMemInput(''); loadToolbox() }) } }} />
                </div>
              </>
            ) : null}
            {toolboxTab === 'tasks' ? (
              <>
                {tasks.length === 0 ? <div className="ai-memory-empty">暂无任务。Agent 做多步任务会用 update_tasks 列计划。</div> : tasks.map((t) => (
                  <div key={t.id} className="ai-memory-item">
                    <span className={'ai-task-dot ' + t.status}>{t.status === 'pending' ? '○' : t.status === 'in_progress' ? '◐' : '●'}</span>
                    <span className="ai-memory-text" style={t.status === 'done' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{t.title}</span>
                  </div>
                ))}
              </>
            ) : null}
            {toolboxTab === 'deleg' ? (
              <>
                {delegs.length === 0 ? <div className="ai-memory-empty">暂无委派。输入一个目标，Agent 后台排队执行。</div> : delegs.map((d) => {
                  const icon = d.status === 'queued' ? '⏳' : d.status === 'running' ? '⏱️' : d.status === 'done' ? '✅' : '❌'
                  const expandable = (d.status === 'done' && d.result) || (d.status === 'error' && d.error)
                  const expanded = expandedDeleg === d.id
                  return (
                    <div key={d.id} className="ai-memory-item" style={{ cursor: expandable ? 'pointer' : 'default', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
                      onClick={() => expandable && setExpandedDeleg(expanded ? null : d.id)}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                        <span style={{ fontSize: 13 }}>{icon}</span>
                        <span className="ai-memory-text">{d.goal}{d.intervalMinutes ? <span style={{ color: 'var(--accent)' }}> 🔁每{d.intervalMinutes}分</span> : null}</span>
                        {d.status === 'queued' ? <button className="ai-close" onClick={(e) => { e.stopPropagation(); void api.cancelDelegation(d.id).then(loadToolbox) }}>×</button> : null}
                        {expandable ? <span style={{ marginLeft: 'auto', color: 'var(--fg-dim)', fontSize: 11 }}>{expanded ? '收起' : '查看'}</span> : null}
                      </div>
                      {expanded ? (
                        <div className="ai-deleg-result">{d.status === 'done' ? d.result : d.error}</div>
                      ) : null}
                    </div>
                  )
                })}
                {delegs.some((d) => d.status === 'done' || d.status === 'error') ? (
                  <button className="ai-chat-clear" style={{ alignSelf: 'flex-start' }} onClick={() => void api.clearDoneDelegations().then((n) => { store.notify('已清除 ' + n + ' 条历史委派', 3000); loadToolbox() })}>🧹 清空已完成</button>
                ) : null}
                <div className="am-inputrow">
                  <input className="ai-input" placeholder="委派目标，回车执行…" value={delegInput}
                    onChange={(e) => setDelegInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && delegInput.trim()) { void api.enqueueDelegation(delegInput.trim(), auto, delegInterval).then(() => { setDelegInput(''); loadToolbox() }) } }} />
                  <input className="ai-input" style={{ width: 90, flex: 'none', marginLeft: 6 }} type="number" min={0} placeholder="每N分" title="每 N 分钟重复(0=只跑一次)" value={delegInterval || ''} onChange={(e) => setDelegInterval(parseInt(e.target.value, 10) || 0)} />
                </div>
              </>
            ) : null}
            {toolboxTab === 'sync' ? (
              <>
                <div className="ai-memory-empty">把记忆 / 任务 / 会话历史打包成 AES-256 加密文件，上传到任意云盘，换设备导入即可恢复。</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button className="ai-apply" style={{ flex: 1 }} onClick={() => void doSyncExport()}>⬇ 导出加密备份</button>
                  <button className="ai-copy" style={{ flex: 1 }} onClick={() => void doSyncImport()}>⬆ 导入恢复</button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div className="ai-chat-body" ref={bodyRef} onScroll={onScroll}>
            {messages.length === 0 ? (
              <div className="ai-chat-empty">
                <p>🤖 <b>Agent</b> — 能替你操作文件，试试：</p>
                <p className="ai-chat-hint">「新建 hello.txt 写 hello」</p>
                <p className="ai-chat-hint">「把项目里所有 TODO 整理成 TODO.md」</p>
                <p className="ai-chat-hint">「读一下 README，总结这项目干嘛的」</p>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={'ai-msg ' + m.role + (m.error ? ' error' : '')}>
                  <div className="ai-msg-role">{m.role === 'user' ? '你' : 'AI'}</div>
                  <div className="ai-msg-text">
                    {m.tools && m.tools.length > 0 ? (
                      <div className="ai-tools">
                        {m.tools.map((tool, i) => {
                          const pending = tool.state === 'pending'
                          return (
                            <div key={i} className="ai-tool">
                              <div className="ai-tool-head">🔧 {tool.name}{!pending && tool.args ? <span className="ai-tool-args"> {tool.args}</span> : null}{pending ? <span className="ai-tool-await">待确认</span> : null}</div>
                              {pending ? (
                                <>
                                  <pre className="ai-tool-result">{tool.detail}</pre>
                                  <div className="ai-tool-actions">
                                    <button className="ai-apply" onClick={() => void api.agentApprove(tool.approvalId ?? '', true)}>允许</button>
                                    <button className="ai-copy" onClick={() => void api.agentApprove(tool.approvalId ?? '', false)}>拒绝</button>
                                  </div>
                                </>
                              ) : tool.result !== undefined ? (
                                <pre className="ai-tool-result">{tool.result}</pre>
                              ) : (
                                <span className="ai-thinking-hint">执行中…</span>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    ) : null}
                    {m.busy && m.reasoning ? <div className="ai-reasoning">{m.reasoning}</div> : null}
                    {m.role === 'assistant' && m.content ? (
                      <>
                        <div className="ai-md" dangerouslySetInnerHTML={{ __html: renderChatMarkdown(m.content) }} />
                        <button className="ai-export-md" onClick={() => void exportMarkdown(m.content)} title="导出为 Markdown 文件">⬇ .md</button>
                      </>
                    ) : m.content || (m.busy ? <span className="ai-thinking-hint">思考中<span className="ai-dots"><i>·</i><i>·</i><i>·</i></span></span> : '')}
                    {m.error && m.content && /apiKey|未配置|配置/.test(m.content) ? (
                      <button className="ai-chat-clear ai-auto-on" style={{ marginTop: 8 }} onClick={() => store.setSettingsOpen(true)}>⚙️ 打开设置</button>
                    ) : null}
                    {m.error && m.content && !/apiKey|未配置|配置/.test(m.content) && m.content !== '（已停止）' ? (
                      <button className="ai-chat-clear" style={{ marginTop: 8 }} onClick={() => retryLastChat()}>🔄 重试</button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="ai-chat-inputrow">
            <textarea
              className="ai-chat-input"
              placeholder="输入问题，Enter 发送，Shift+Enter 换行"
              value={input}
              rows={1}
              onChange={(e) => {
                setInput(e.target.value)
                // 输入框自适应高度（最高 6 行）
                const el = e.target
                el.style.height = 'auto'
                el.style.height = Math.min(el.scrollHeight, 132) + 'px'
              }}
              onKeyDown={(e) => {
                // 中文输入法组合中（isComposing）的 Enter 用于确认候选词，不应发送
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            {busy ? (
              <button className="ai-chat-send stop" title="停止当前 Agent" onClick={() => stopAgentChat()}>■ 停止</button>
            ) : (
              <button className="ai-chat-send" disabled={!input.trim()} onClick={send}>发送</button>
            )}
          </div>
        </>
      )}
    </div>
  )
}