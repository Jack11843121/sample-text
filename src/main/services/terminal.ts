import os from 'os'
import { spawn } from 'child_process'
import * as pty from '@homebridge/node-pty-prebuilt-multiarch'

// ---------------------------------------------------------------------------
// 多会话交互式终端（node-pty 伪终端）。每个会话一个 sessionId。
// 支持本地 shell 与 SSH 等自定义命令。
// ---------------------------------------------------------------------------

export interface PtySpawnOptions {
  command: string
  args: string[]
  cwd: string
  cols: number
  rows: number
}

const sessions = new Map<string, pty.IPty>()

function baseEnv(): NodeJS.ProcessEnv {
  return { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: process.env.LANG || 'en_US.UTF-8' }
}

export function localShellCommand(): string {
  if (process.platform === 'win32') return process.env.COMSPEC || 'cmd.exe'
  return process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
}

/** 启动一个会话；onData 接收 pty 输出，onExit 进程退出后触发 */
export function spawnPtySession(
  sessionId: string,
  opts: PtySpawnOptions,
  onData: (data: string) => void,
  onExit: () => void
): void {
  // 同 id 已有会话则先关闭
  const prev = sessions.get(sessionId)
  if (prev) {
    try { prev.kill() } catch { /* 忽略 */ }
    sessions.delete(sessionId)
  }
  try {
    const p = pty.spawn(opts.command, opts.args || [], {
      name: 'xterm-256color',
      cols: opts.cols > 0 ? opts.cols : 120,
      rows: opts.rows > 0 ? opts.rows : 30,
      cwd: opts.cwd || os.homedir(),
      env: baseEnv()
    })
    sessions.set(sessionId, p)
    p.onData(onData)
    p.onExit(() => {
      sessions.delete(sessionId)
      onData('\r\n[进程已退出]\r\n')
      onExit()
    })
  } catch (e) {
    onData('\r\n[无法启动：' + String(e) + ']\r\n')
    onExit()
  }
}

export function writePtySession(sessionId: string, data: string): void {
  sessions.get(sessionId)?.write(data)
}

export function resizePtySession(sessionId: string, cols: number, rows: number): void {
  const t = sessions.get(sessionId)
  if (t && cols > 0 && rows > 0) {
    try { t.resize(cols, rows) } catch { /* 忽略 */ }
  }
}

export function killPtySession(sessionId: string): void {
  const t = sessions.get(sessionId)
  sessions.delete(sessionId)
  if (t) {
    try { t.kill() } catch { /* 忽略 */ }
  }
}

// ---------------------------------------------------------------------------
// 单命令执行（命令面板用，非交互）
// ---------------------------------------------------------------------------

export interface TerminalResult {
  code: number | null
  output: string
}

export function runTerminalCommand(cmd: string, cwd: string, timeoutMs = 60_000): Promise<TerminalResult> {
  return new Promise((resolve) => {
    let output = ''
    let done = false
    const finish = (code: number | null): void => {
      if (done) return
      done = true
      resolve({ code, output })
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(cmd, { cwd: cwd || process.env.HOME, shell: true })
    } catch (e) {
      resolve({ code: 1, output: '无法启动命令：' + String(e) })
      return
    }
    const cap = (s: string): string => output + s
    child.stdout?.on('data', (d: Buffer) => { output = cap(d.toString()) })
    child.stderr?.on('data', (d: Buffer) => { output = cap(d.toString()) })
    child.on('error', () => finish(1))
    child.on('close', (code) => finish(code))
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* 忽略 */ }
      output = cap(`\n[命令超时 ${timeoutMs / 1000}s，已终止]\n`)
      finish(null)
    }, timeoutMs)
    child.on('close', () => clearTimeout(timer))
  })
}

// 兼容旧单会话导出（命令执行面板/自检之前用过）
export function spawnPty(cwd: string, cols: number, rows: number, onData: (d: string) => void, onExit: () => void): void {
  spawnPtySession('single', { command: localShellCommand(), args: [], cwd, cols, rows }, onData, onExit)
}
export function writePty(data: string): void { writePtySession('single', data) }
export function resizePty(cols: number, rows: number): void { resizePtySession('single', cols, rows) }
export function killPty(): void { killPtySession('single') }