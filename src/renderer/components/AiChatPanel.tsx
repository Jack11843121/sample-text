import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { store, useAppState } from '../store'
import { clearChat, doAgentUndo, getChatMessages, getChatMode, getPendingImage, isAgentAutoApprove, isAgentUndoable, isChatBusy, sendAgentChat, sendChat, setAgentAutoApprove, setChatMode, setPendingImage, subscribeChat } from '../features/ai'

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
  // 是否「吸底」：在底部时自动跟随新消息滚动；手动上翻看历史则不打扰
  const stickBottom = useRef(true)

  const messages = getChatMessages()
  const busy = isChatBusy()
  const mode = getChatMode()
  const undoable = isAgentUndoable()
  const auto = isAgentAutoApprove()
  const img = getPendingImage()

  // 消息更新（含流式逐字）时，若在底部则滚到底
  useEffect(() => {
    const el = bodyRef.current
    if (el && stickBottom.current) el.scrollTop = el.scrollHeight
  }, [messages])

  // 面板打开时默认滚到最新位置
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

  function onScroll(): void {
    const el = bodyRef.current
    if (!el) return
    stickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }

  if (!state.ui.aiChatOpen) return null

  function send(): void {
    if (!input.trim() || busy) return
    stickBottom.current = true
    if (mode === 'agent') sendAgentChat(input)
    else sendChat(input)
    setInput('')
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
          <button className="ai-chat-clear" title="打开 Agent 工具箱（记忆/任务/委派/同步）" onClick={() => store.setAgentManagerOpen(true)}>🧰 工具箱</button>
          <button className="ai-chat-clear" onClick={() => setChatMode(mode === 'agent' ? 'chat' : 'agent')}>
            {mode === 'agent' ? '🤖 Agent' : '💬 聊天'}
          </button>
          <button className="ai-chat-clear" onClick={() => clearChat()}>清空</button>
          <button className="ai-close" onClick={() => store.setAiChatOpen(false)}>×</button>
        </div>
      </div>
      <div className="ai-chat-body" ref={bodyRef} onScroll={onScroll}>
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