import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { store, useAppState } from '../store'
import { clearChat, doAgentUndo, getChatMessages, getChatMode, getPendingImage, isAgentAutoApprove, isAgentUndoable, isChatBusy, sendAgentChat, sendChat, setAgentAutoApprove, setChatMode, setPendingImage, subscribeChat } from '../features/ai'
import type { AgentTask, Delegation, MemoryFact } from '@shared/types'
import { promptText } from '../features/prompt'

const api = window.sampleText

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

export function AiChatPanel() {
  const state = useAppState()
  useChat()
  const [input, setInput] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)
  const [showMemory, setShowMemory] = useState(false)
  const [facts, setFacts] = useState<MemoryFact[]>([])
  const [memInput, setMemInput] = useState('')
  const [showTasks, setShowTasks] = useState(false)
  const [tasks, setTasks] = useState<AgentTask[]>([])
  const [showDeleg, setShowDeleg] = useState(false)
  const [delegs, setDelegs] = useState<Delegation[]>([])
  const [delegInput, setDelegInput] = useState('')
  const [delegInterval, setDelegInterval] = useState(0)
  const [showSync, setShowSync] = useState(false)

  const messages = getChatMessages()
  const busy = isChatBusy()
  const mode = getChatMode()
  const undoable = isAgentUndoable()
  const auto = isAgentAutoApprove()
  const img = getPendingImage()

  useMemo(() => {
    // 自动滚动到底部
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
    return undefined
  }, [messages])

  // 所有 hooks 必须在早退（return null）之前，否则 aiChatOpen 切换会破坏 hook 顺序
  useEffect(() => {
    if (showDeleg) void api.listDelegations().then(setDelegs).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDeleg, messages])
  useEffect(() => {
    if (showTasks) void api.listAgentTasks().then(setTasks).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showTasks, messages])

  if (!state.ui.aiChatOpen) return null

  function send(): void {
    if (!input.trim() || busy) return
    if (mode === 'agent') sendAgentChat(input)
    else sendChat(input)
    setInput('')
  }

  function loadFacts(): void {
    void api.memoryList().then(setFacts).catch(() => {})
  }
  function toggleMemory(): void {
    const next = !showMemory
    setShowMemory(next)
    if (next) loadFacts()
  }
  function loadTasks(): void {
    void api.listAgentTasks().then(setTasks).catch(() => {})
  }
  function toggleTasks(): void {
    const next = !showTasks
    setShowTasks(next)
    if (next) loadTasks()
  }
  function loadDelegs(): void {
    void api.listDelegations().then(setDelegs).catch(() => {})
  }
  function toggleDeleg(): void {
    const next = !showDeleg
    setShowDeleg(next)
    if (next) void api.listDelegations().then(setDelegs).catch(() => {})
  }

  async function doSyncExport(): Promise<void> {
    const pass = await promptText('设置一个同步密码（用于加密导出，务必记住它）：')
    if (!pass) return
    try {
      const blob = await api.exportSync(pass)
      const dest = await api.saveDialog('sample-text-sync.txt')
      if (dest.canceled || !dest.path) return
      await api.writeFile(dest.path, blob)
      store.notify('已导出加密备份 → 请上传到你的云盘，换设备后导入即可恢复', 8000)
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
      loadFacts(); loadTasks(); loadDelegs()
    } catch (e) {
      store.notify('导入失败（密码错误或数据损坏）：' + String((e as Error)?.message ?? e), 6000)
    }
  }

  return (
    <div className="ai-chat">
      <div className="ai-chat-head">
        <span className="ai-chat-title">🤖 AI 助手</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {undoable ? <button className="ai-chat-clear" onClick={() => void doAgentUndo()}>↩ 撤销改动</button> : null}
          <button className={auto ? 'ai-chat-clear ai-auto-on' : 'ai-chat-clear'} title="开启后 Agent 改文件/跑命令不再逐条询问（仍可撤销）" onClick={() => setAgentAutoApprove(!auto)}>
            {auto ? '⚡ 自动执行' : '🖐 逐条确认'}
          </button>
          <button className="ai-chat-clear" onClick={() => setShowSync(!showSync)}>🔒 同步</button>
          <button className="ai-chat-clear" onClick={toggleDeleg}>🎯 委派</button>
          <button className="ai-chat-clear" onClick={toggleTasks}>📋 任务</button>
          <button className="ai-chat-clear" onClick={toggleMemory}>🧠 记忆</button>
          <button className="ai-chat-clear" onClick={() => setChatMode(mode === 'agent' ? 'chat' : 'agent')}>
            {mode === 'agent' ? '🤖 Agent' : '💬 聊天'}
          </button>
          <button className="ai-chat-clear" onClick={() => clearChat()}>清空</button>
          <button className="ai-close" onClick={() => store.setAiChatOpen(false)}>×</button>
        </div>
      </div>
      {showSync ? (
        <div className="ai-memory">
          <div className="ai-memory-head">🔒 云端加密同步（可选，本地优先）</div>
          <div className="ai-memory-empty" style={{ padding: '4px 0' }}>
            把记忆 / 任务 / 会话历史打包成 AES-256 加密文件，你自己上传到任意云盘，换设备导入即可恢复——不绑定任何云服务。
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="ai-apply" style={{ flex: 1 }} onClick={() => void doSyncExport()}>⬇ 导出加密备份</button>
            <button className="ai-copy" style={{ flex: 1 }} onClick={() => void doSyncImport()}>⬆ 导入恢复</button>
          </div>
        </div>
      ) : null}
      {showDeleg ? (
        <div className="ai-memory">
          <div className="ai-memory-head">🎯 委派任务（后台排队执行，不阻塞聊天）</div>
          <div className="ai-memory-list">
            {delegs.length === 0 ? (
              <div className="ai-memory-empty">还没委派任务。下面输入一个目标，agent 会后台执行并在完成时通知你。</div>
            ) : delegs.map((d) => {
              const icon = d.status === 'queued' ? '⏳' : d.status === 'running' ? '⏱️' : d.status === 'done' ? '✅' : '❌'
              return (
                <div key={d.id} className="ai-memory-item">
                  <span style={{ fontSize: 13 }}>{icon}</span>
                  <span className="ai-memory-text">{d.goal}{d.intervalMinutes ? <span style={{ color: 'var(--accent)' }}> 🔁每{d.intervalMinutes}分</span> : null}{d.error ? <span style={{ color: '#e05353' }}> {d.error}</span> : null}</span>
                  {d.status === 'queued' ? <button className="ai-close" onClick={() => void api.cancelDelegation(d.id).then(loadDelegs)}>×</button> : null}
                </div>
              )
            })}
          </div>
          <div className="ai-memory-inputrow">
            <input
              className="ai-input"
              placeholder="委派一个目标，回车执行（如：把项目里所有 TODO 整理成 TODO.md）…"
              value={delegInput}
              onChange={(e) => setDelegInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && delegInput.trim()) {
                  void api.enqueueDelegation(delegInput.trim(), auto, delegInterval).then(() => { setDelegInput(''); loadDelegs() })
                }
              }}
            />
            <input
              className="ai-input"
              style={{ width: 92, flex: 'none', marginLeft: 6 }}
              type="number" min={0} step={1} placeholder="每N分"
              title="每 N 分钟重复（0=只跑一次）"
              value={delegInterval || ''}
              onChange={(e) => setDelegInterval(parseInt(e.target.value, 10) || 0)}
            />
          </div>
        </div>
      ) : null}
      {showTasks ? (
        <div className="ai-memory">
          <div className="ai-memory-head">📋 任务清单（agent 做多步任务会自动列计划）</div>
          <div className="ai-memory-list">
            {tasks.length === 0 ? (
              <div className="ai-memory-empty">暂无任务。给 agent 一个多步目标，它会用 update_tasks 列出计划。</div>
            ) : tasks.map((t) => (
              <div key={t.id} className="ai-memory-item">
                <span className={'ai-task-dot ' + t.status}>{t.status === 'pending' ? '○' : t.status === 'in_progress' ? '◐' : '●'}</span>
                <span className="ai-memory-text" style={t.status === 'done' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{t.title}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {showMemory ? (
        <div className="ai-memory">
          <div className="ai-memory-head">🧠 长期记忆（跨会话，agent 会记住你的偏好）</div>
          <div className="ai-memory-list">
            {facts.length === 0 ? (
              <div className="ai-memory-empty">还没有记忆。对话中 agent 会自动用 remember 记下你的偏好/技术栈/约定。</div>
            ) : facts.map((f) => (
              <div key={f.id} className="ai-memory-item">
                <span className="ai-memory-text">{f.text}</span>
                <button className="ai-close" onClick={() => void api.memoryRemove(f.id).then(loadFacts)}>×</button>
              </div>
            ))}
          </div>
          <div className="ai-memory-inputrow">
            <input
              className="ai-input"
              placeholder="手动添加一条记忆，回车保存…"
              value={memInput}
              onChange={(e) => setMemInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && memInput.trim()) {
                  void api.memoryAdd(memInput.trim()).then(() => { setMemInput(''); loadFacts() })
                }
              }}
            />
          </div>
        </div>
      ) : null}
      <div className="ai-chat-body" ref={bodyRef}>
        {messages.length === 0 ? (
          <div className="ai-chat-empty">
            {mode === 'agent' ? (
              <>
                <p>🤖 <b>Agent 模式</b> — 能替你操作文件，试试：</p>
                <p className="ai-chat-hint">「新建 hello.txt 写 hello」</p>
                <p className="ai-chat-hint">「把项目里所有 TODO 整理成 TODO.md」</p>
                <p className="ai-chat-hint">「读一下 README，总结这项目干嘛的」</p>
              </>
            ) : (
              <>
                <p>💬 <b>聊天模式</b> — 问答 / 翻译 / 改写：</p>
                <p className="ai-chat-hint">「解释这段代码」</p>
                <p className="ai-chat-hint">「帮我把这段改成 Python」</p>
              </>
            )}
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
              {m.content || (m.busy ? <span className="ai-thinking-hint">思考中<span className="ai-dots"><i>·</i><i>·</i><i>·</i></span></span> : '')}
            </div>
            </div>
          ))
        )}
      </div>
      <div className="ai-chat-inputrow">
        <button className={img ? 'ai-chat-clear ai-auto-on' : 'ai-chat-clear'} title="附加图片（多模态，需视觉模型）" onClick={() => {
          void api.openDialog().then((r) => {
            if (r.canceled || !r.paths?.length) return
            void api.readImageDataUrl(r.paths[0]).then(({ dataUrl }) => { if (dataUrl) setPendingImage(dataUrl) })
          }).catch(() => {})
        }}>🖼{img ? '✓' : ''}</button>
        <textarea
          className="ai-chat-input"
          placeholder="输入问题，Enter 发送，Shift+Enter 换行"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
        />
        <button className="ai-chat-send" disabled={busy || !input.trim()} onClick={send}>
          {busy ? '…' : '发送'}
        </button>
      </div>
    </div>
  )
}