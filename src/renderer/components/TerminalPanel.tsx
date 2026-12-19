import { useRef, useState } from 'react'
import { store, useAppState } from '../store'

const api = window.sampleText

export function TerminalPanel() {
  const state = useAppState()
  const [cmd, setCmd] = useState('')
  const [output, setOutput] = useState('')
  const [running, setRunning] = useState(false)
  const [history, setHistory] = useState<string[]>([])
  const [histIdx, setHistIdx] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)

  if (!state.ui.terminalOpen) return null
  const cwd = state.folderPaths[0] || '~'

  async function run(): Promise<void> {
    const c = cmd.trim()
    if (!c || running) return
    setRunning(true)
    setOutput((o) => (o ? o + '\n' : '') + '$ ' + c + '\n')
    const r = await api.runTerminal(c, state.folderPaths[0] ?? '')
    setOutput((o) => o + (r.output ? r.output : '') + (r.output && !r.output.endsWith('\n') ? '\n' : '') + (r.code != null ? '\n[退出码 ' + r.code + ']\n' : ''))
    setRunning(false)
    setHistory((h) => [c, ...h.filter((x) => x !== c)].slice(0, 50))
    setHistIdx(-1)
    setCmd('')
    inputRef.current?.focus()
  }

  return (
    <div className="panel terminal-panel">
      <div className="panel-header">
        <span className="panel-title">命令执行</span>
        <span className="panel-close no-drag" onClick={() => store.setTerminalOpen(false)}>×</span>
      </div>
      <div className="terminal-input-row">
        <span className="terminal-prompt">$</span>
        <input
          ref={inputRef}
          className="terminal-input"
          placeholder={'输入命令，Enter 执行（工作目录：' + (cwd.split(/[/\\]/).pop() || cwd) + '）'}
          value={cmd}
          autoFocus
          onChange={(e) => setCmd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) void run()
            else if (e.key === 'ArrowUp') {
              e.preventDefault()
              const ni = Math.min(histIdx + 1, history.length - 1)
              if (history[ni] != null) { setHistIdx(ni); setCmd(history[ni]) }
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              const ni = histIdx - 1
              if (ni < 0) setCmd('')
              else { setHistIdx(ni); setCmd(history[ni] ?? '') }
            }
          }}
        />
        <button className="find-replace-all" onClick={() => void run()} disabled={running || !cmd.trim()}>
          {running ? '运行中…' : '运行'}
        </button>
      </div>
      <div className="panel-body">
        <pre className="terminal-output">{output || '（在此执行命令，如 ls / git status / npm test…）'}</pre>
      </div>
    </div>
  )
}