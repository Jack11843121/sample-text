import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { store, useAppState } from '../store'
import { IPC } from '@shared/types'

const api = window.sampleText

export function TerminalPanel() {
  const state = useAppState()
  const open = state.ui.terminalOpen
  const cwd = state.folderPaths[0] ?? ''
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const el = containerRef.current
    if (!el) return

    const term = new Terminal({
      fontSize: 13,
      fontFamily: "'SFMono-Regular', Consolas, Menlo, monospace",
      cursorBlink: true,
      scrollback: 5000,
      theme: { background: '#1b1e24', foreground: '#d7dce3', cursor: '#d7dce3' }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    fit.fit()

    const offData = api.on(IPC.TERMINAL_DATA, (d) => { term.write(String(d ?? '')) })
    const dataSub = term.onData((d) => { void api.terminalInput(d) })

    void api.terminalSpawn(cwd, term.cols, term.rows)

    const ro = new ResizeObserver(() => {
      try {
        fit.fit()
        void api.terminalResize(term.cols, term.rows)
      } catch { /* 忽略 */ }
    })
    ro.observe(el)

    // 点击面板自动聚焦终端
    term.focus()

    return () => {
      ro.disconnect()
      offData()
      dataSub.dispose()
      void api.terminalKill()
      term.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  return (
    <div className="panel terminal-panel">
      <div className="panel-header">
        <span className="panel-title">终端{state.folderPaths[0] ? ' · ' + (state.folderPaths[0].split(/[/\\]/).pop() ?? '') : ''}</span>
        <span className="panel-close no-drag" onClick={() => store.setTerminalOpen(false)}>×</span>
      </div>
      <div className="terminal-host" ref={containerRef}></div>
    </div>
  )
}