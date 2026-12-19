import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { IPC } from '@shared/types'

const api = window.sampleText

/** 单个 xterm 终端实例：先注册数据监听，再通知主进程 spawn 会话，避免早期输出丢失。*/
export default function XtermTerminal({
  sessionId,
  command,
  args,
  cwd,
  onRegister
}: {
  sessionId: string
  command?: string
  args?: string[]
  cwd?: string
  onRegister?: (t: Terminal | null) => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const term = new Terminal({
      fontSize: 13,
      fontFamily: "'SFMono-Regular', Consolas, Menlo, monospace",
      cursorBlink: true,
      scrollback: 5000,
      theme: { background: '#1b1e24', foreground: '#d7dce3', cursor: '#d7dce3' }
    })
    onRegister?.(term)
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    const doFit = (): void => {
      try { fit.fit() } catch { /* 忽略 */ }
    }
    doFit()

    // 先注册监听，再 spawn，保证 shell 的欢迎输出不丢
    const offData = api.on(IPC.TERMINAL_DATA, (sid, d) => {
      if (sid === sessionId) term.write(String(d ?? ''))
    })
    void api.terminalSpawn({ sessionId, command, args, cwd, cols: term.cols, rows: term.rows })

    const dataSub = term.onData((d) => { void api.terminalInput(sessionId, d) })
    const ro = new ResizeObserver(() => {
      doFit()
      void api.terminalResize(sessionId, term.cols, term.rows)
    })
    ro.observe(el)
    term.focus()

    return () => {
      ro.disconnect()
      offData()
      dataSub.dispose()
      void api.terminalKill(sessionId)
      term.dispose()
      onRegister?.(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  return <div className="xterm-host" ref={hostRef} />
}