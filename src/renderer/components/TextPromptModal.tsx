import { useRef, useSyncExternalStore } from 'react'
import { cancelPrompt, getPromptState, setPromptValue, submitPrompt, subscribePrompt } from '../features/prompt'

let tick = 0
function useTick(): number {
  return useSyncExternalStore(
    (l) =>
      subscribePrompt(() => {
        tick += 1
        l()
      }),
    () => tick
  )
}

export function TextPromptModal() {
  useTick()
  const s = getPromptState()
  const ref = useRef<HTMLInputElement>(null)
  if (!s.open) return null
  return (
    <div className="ai-mask" onMouseDown={(e) => {
      if (e.target === e.currentTarget) cancelPrompt()
    }}>
      <div className="prompt-panel">
        <div className="prompt-title">{s.title}</div>
        <input
          ref={ref}
          autoFocus
          type={s.masked ? 'password' : 'text'}
          className="ai-input"
          style={{ width: '100%', boxSizing: 'border-box' }}
          value={s.value}
          onChange={(e) => setPromptValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submitPrompt()
            else if (e.key === 'Escape') cancelPrompt()
          }}
        />
        <div className="prompt-foot">
          <button className="ai-copy" onClick={cancelPrompt}>取消</button>
          <button className="ai-apply" onClick={submitPrompt}>确定</button>
        </div>
      </div>
    </div>
  )
}