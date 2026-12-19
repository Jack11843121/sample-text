import { spawn } from 'child_process'

export interface TerminalResult {
  code: number | null
  output: string
}

/**
 * 执行一条 shell 命令（在当前工作目录），流式收集 stdout+stderr。
 * 单命令版「命令执行面板」；不依赖 node-pty，跨平台安全。
 */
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

    child.on('error', (e) => finish(1))
    child.on('close', (code) => finish(code))

    const timer = setTimeout(() => {
      try { child.kill() } catch { /* 忽略 */ }
      output = cap(`\n[命令超时 ${timeoutMs / 1000}s，已终止]\n`)
      finish(null)
    }, timeoutMs)
    child.on('close', () => clearTimeout(timer))
  })
}