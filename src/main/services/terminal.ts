import os from 'os'
import { spawn } from 'child_process'
import * as pty from '@homebridge/node-pty-prebuilt-multiarch'

// ---------------------------------------------------------------------------
// 真·交互式终端（node-pty 伪终端）
// ---------------------------------------------------------------------------

let term: pty.IPty | null = null

function shellCommand(): string {
  if (process.platform === 'win32') return process.env.COMSPEC || 'cmd.exe'
  return process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
}

/** 启动一个交互式 shell 会话；onData 回调接收 pty 输出，onExit 回调在退出后触发 */
export function spawnPty(
  cwd: string,
  cols: number,
  rows: number,
  onData: (data: string) => void,
  onExit: () => void
): void {
  killPty()
  const shell = shellCommand()
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: process.env.LANG || 'en_US.UTF-8' }
  try {
    term = pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols: cols > 0 ? cols : 120,
      rows: rows > 0 ? rows : 30,
      cwd: cwd || os.homedir(),
      env
    })
  } catch (e) {
    onData('\r\n[无法启动 shell：' + String(e) + ']\r\n')
    return
  }
  term.onData(onData)
  term.onExit(() => {
    const t = term
    term = null
    if (t) onData('\r\n[进程已退出]\r\n')
    onExit()
  })
}

export function writePty(data: string): void {
  term?.write(data)
}

export function resizePty(cols: number, rows: number): void {
  if (term && cols > 0 && rows > 0) {
    try { term.resize(cols, rows) } catch { /* 忽略 resize 失败 */ }
  }
}

export function killPty(): void {
  const t = term
  term = null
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