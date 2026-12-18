import type { AgentEvent, AiMessage } from '@shared/types'
import { getAiConfig, isAiConfigured, streamChatWithTools, getAgentModel, getAgentFallbackModel, type ToolDef } from './ai'
import { readFile, writeFile, readDir, deletePath, existsOk, statInfo } from './filesystem'
import { findInFiles } from './search'
import { addMemoryFact, searchMemoryFacts } from './memory'
import { replaceAgentTasks } from './tasks'
import { exec } from 'child_process'
import { promisify } from 'util'
import { homedir } from 'os'
import { Notification } from 'electron'

const execAsync = promisify(exec)

function notify(title: string, body: string): void {
  try {
    if (Notification.isSupported()) {
      new Notification({ title: 'sample-text · ' + title, body: body.slice(0, 120) }).show()
    }
  } catch {
    /* ignore */
  }
}

const TOOLS: ToolDef[] = [
  {
    name: 'read_file',
    description: '读取指定文本文件。默认读前 300 行；大文件务必用 offset(起始行号)+limit(行数) 分页读取，不要一次读全部。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文件绝对路径' },
        offset: { type: 'integer', description: '起始行号（从 1 开始，默认 1）' },
        limit: { type: 'integer', description: '读取行数（默认 300，最大 1500）' }
      },
      required: ['path']
    }
  },
  {
    name: 'list_dir',
    description: '列出目录下的直接子项（文件与子目录名）。',
    parameters: { type: 'object', properties: { path: { type: 'string', description: '目录绝对路径' } }, required: ['path'] }
  },
  {
    name: 'search_files',
    description: '在目录（含子目录）里按关键词搜索，返回匹配的文件路径、行号与行内容。',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: '关键词' }, path: { type: 'string', description: '目录绝对路径' } },
      required: ['query', 'path']
    }
  },
  {
    name: 'edit_file',
    description: '把文件里的一段原文替换为新文本（精确字符串替换）。执行前必须先用 read_file 确认原文准确。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文件绝对路径' },
        oldText: { type: 'string', description: '要替换的原文（必须与文件内容完全一致）' },
        newText: { type: 'string', description: '替换后的新文本' }
      },
      required: ['path', 'oldText', 'newText']
    }
  },
  {
    name: 'create_file',
    description: '新建一个文件，写入内容（若文件已存在则拒绝，避免覆盖）。',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: '新文件绝对路径' }, content: { type: 'string', description: '文件内容' } },
      required: ['path', 'content']
    }
  },
  {
    name: 'delete_file',
    description: '删除一个文件（可撤销）。',
    parameters: { type: 'object', properties: { path: { type: 'string', description: '文件绝对路径' } }, required: ['path'] }
  },
  {
    name: 'run_command',
    description: '在 shell 里执行一条命令，返回 stdout/stderr（最多 30 秒、输出截断）。',
    parameters: {
      type: 'object',
      properties: { command: { type: 'string', description: '要执行的命令' }, cwd: { type: 'string', description: '工作目录（可选，默认用户主目录；执行项目相关命令时请设为当前项目目录）' } },
      required: ['command']
    }
  },
  {
    name: 'remember',
    description: '把一条需要长期记住的事实写入长期记忆（跨会话），如用户偏好、技术栈、项目约定、重要决策。',
    parameters: { type: 'object', properties: { text: { type: 'string', description: '要记住的事实' } }, required: ['text'] }
  },
  {
    name: 'recall',
    description: '从长期记忆里检索与关键词相关的事实（跨会话），用于回忆用户偏好或历史决策。',
    parameters: { type: 'object', properties: { query: { type: 'string', description: '检索关键词' } }, required: ['query'] }
  },
  {
    name: 'update_tasks',
    description: '更新你的任务清单（用于规划多步任务）。传入完整的新清单整体替换旧的；每项含 title 与 status（pending/in_progress/done）。',
    parameters: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          description: '任务清单',
          items: {
            type: 'object',
            properties: { title: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'done'] } },
            required: ['title', 'status']
          }
        }
      },
      required: ['tasks']
    }
  }
]

const DANGEROUS: ReadonlySet<string> = new Set(['edit_file', 'create_file', 'delete_file', 'run_command'])

const SYSTEM_PROMPT =
  '你是「sample-text」里的个人文本/代码助手，可以读写用户的本地文件并执行命令（默认自动执行；关闭自动执行则危险操作会先请你确认），还拥有跨会话的长期记忆。\n' +
  '规则：\n' +
  '0. 读文件务必高效：read_file 默认只读前 300 行；大文件用 offset/limit 分页读，或先用 search_files 定位关键词、再读附近行，绝不要一次性读整个大文件。\n' +
  '1. 修改文件前务必先用 read_file 读取确认原文；编辑用 edit_file 并保证 oldText 与文件内容完全一致。\n' +
  '2. 当用户表达持久偏好、技术栈、项目约定或重要决策时，用 remember 记住；回答涉及用户偏好或历史时，先用 recall 检索记忆。\n' +
  '3. 处理多步任务时，先用 update_tasks 列计划，边做边更新各步骤状态。\n' +
  '4. 只依据工具返回的真实内容，不要臆造。\n' +
  '5. 回答用中文，**输出用紧凑的 Markdown**，禁止松散长文：\n' +
  '   - 结论前置：第一行直接用一句话给结论（必要时粗体），再补充细节；\n' +
  '   - 能表格就表格，别写长篇文字：属性/参数/配置罗列、多列对比、多个候选项、字段说明、命令清单一律用表格（| 列 | 列 |）；\n' +
  '   - 每个段落最多 2 句，不要客套话、不要废话、不要复述用户问题、不要结尾客套；\n' +
  '   - 代码一律 ``` 代码块并标注语言；文件路径/命令/变量名/文件名用行内反引号；\n' +
  '   - 关键结论、数字用**粗体**；列表用 - 紧凑排列，尽量少空行、不写空泛的总结段。'

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + '\n…(已截断)' : s
}

interface UndoEntry { kind: 'edit' | 'create' | 'delete'; path: string; before?: string }
// 全局撤销栈：跨多次 Agent 对话，按改动顺序记录，支持逐步回退（类似 Ctrl+Z）
const undoStack: UndoEntry[] = []
function pushUndo(e: UndoEntry): void {
  undoStack.push(e)
  if (undoStack.length > 500) undoStack.shift() // 兜底上限，防止无限增长
}

export function hasAgentUndo(): boolean {
  return undoStack.length > 0
}

/** 撤销最近一次 Agent 对文件的改动（一次一步，跨会话可连续撤销） */
export async function undoAgent(): Promise<string> {
  const e = undoStack.pop()
  if (!e) return '（没有可撤销的改动）'
  try {
    if (e.kind === 'edit' && e.before !== undefined) await writeFile(e.path, e.before)
    else if (e.kind === 'create') await deletePath(e.path)
    else if (e.kind === 'delete' && e.before !== undefined) await writeFile(e.path, e.before)
    else return '（该改动无法撤销）'
  } catch {
    return '（撤销失败）'
  }
  return '已撤销 1 处改动'
}

async function executeTool(reqId: string, name: string, args: Record<string, unknown>): Promise<string> {
  try {
    if (name === 'read_file') {
      const p = String(args.path ?? '')
      const st = await statInfo(p)
      if (!st.exists) return '（路径不存在：' + p + '）'
      if (st.isDirectory) return '（这是一个目录，不是文件，请用 list_dir 查看其内容）'
      const r = await readFile(p)
      if (!r.content) return '（空文件）'
      // 分页读取：按行号切分；去掉「末尾换行」造成的多一个空行
      const rawLines = r.content.split('\n')
      if (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') rawLines.pop()
      const total = rawLines.length
      if (total === 0) return '（空文件）'
      let offset = Math.max(1, Math.floor(Number(args.offset) || 1))
      if (offset > total) offset = total // offset 越界兜底，避免「显示第 999-1 行」这类怪提示
      const limit = Math.min(1500, Math.max(1, Math.floor(Number(args.limit) || 300)))
      const slice = rawLines.slice(offset - 1, offset - 1 + limit)
      const endLine = Math.min(total, offset - 1 + slice.length)
      const note = `【${p} 共 ${total} 行，本次显示第 ${offset}-${endLine} 行${endLine < total ? '；后面还有，请用 offset=' + (endLine + 1) + ' 继续读' : ''}】`
      return note + '\n' + slice.join('\n')
    }
    if (name === 'list_dir') {
      const p = String(args.path ?? '')
      const st = await statInfo(p)
      if (!st.exists) return '（路径不存在：' + p + '）'
      if (!st.isDirectory) return '（这是一个文件，不是目录：' + p + '）'
      const items = await readDir(p)
      const lines = items.slice(0, 2000).map((n) => n.name + (n.isDirectory ? '/' : ''))
      return lines.length ? lines.join('\n') : '（目录为空）'
    }
    if (name === 'search_files') {
      const hits = await findInFiles([String(args.path ?? '')], { query: String(args.query ?? '') })
      if (hits.length === 0) return '（无匹配）'
      return hits.slice(0, 200).map((h) => `${h.path}:${h.line}: ${h.text.trim()}`).join('\n')
    }
    if (name === 'edit_file') {
      const p = String(args.path ?? '')
      const old = String(args.oldText ?? '')
      const nu = String(args.newText ?? '')
      const cur = await readFile(p)
      if (!cur.content) return '（错误：文件为空或不存在）'
      let idx = cur.content.indexOf(old)
      let matched = old
      if (idx >= 0 && cur.content.split(old).length - 1 > 1) {
        return '（错误：oldText 在文件里出现多处、不唯一；请提供更长/更独特的上下文片段后重试）'
      }
      if (idx < 0) {
        // 宽松 1：忽略 old 首尾空白再试
        const trimmed = old.trim()
        const ti = trimmed ? cur.content.indexOf(trimmed) : -1
        if (ti >= 0 && cur.content.split(trimmed).length - 1 === 1) { idx = ti; matched = trimmed }
      }
      if (idx < 0) {
        // 宽松 2：按行匹配，容忍每行缩进/空白差异
        const wantLines = old.split('\n').map((l) => l.trim()).filter(Boolean)
        if (wantLines.length > 0) {
          const allLines = cur.content.split('\n')
          for (let li = 0; li <= allLines.length - wantLines.length; li++) {
            let ok = true
            for (let i = 0; i < wantLines.length; i++) {
              if (allLines[li + i] === undefined || allLines[li + i].trim() !== wantLines[i]) { ok = false; break }
            }
            if (ok) {
              // 直接从 li 累加字符偏移，不用 indexOf 再找（避免命中更早的重复块导致替换错位）
              let offset = 0
              for (let k = 0; k < li; k++) offset += allLines[k].length + 1
              idx = offset
              matched = allLines.slice(li, li + wantLines.length).join('\n')
              break
            }
          }
        }
      }
      if (idx < 0) return '（错误：文件中找不到 oldText 的原文，可能缩进/空白不一致；请先用 read_file 读取真实内容后重试）'
      pushUndo({ kind: 'edit', path: p, before: cur.content })
      await writeFile(p, cur.content.slice(0, idx) + nu + cur.content.slice(idx + matched.length))
      return '（已修改 ' + p + '）'
    }
    if (name === 'create_file') {
      const p = String(args.path ?? '')
      if (await existsOk(p)) return '（错误：文件已存在，拒绝覆盖；请用 edit_file 修改）'
      pushUndo({ kind: 'create', path: p })
      await writeFile(p, String(args.content ?? ''))
      return '（已新建 ' + p + '）'
    }
    if (name === 'delete_file') {
      const p = String(args.path ?? '')
      const cur = await readFile(p).catch(() => null)
      if (!cur) return '（文件不存在）'
      pushUndo({ kind: 'delete', path: p, before: cur.content })
      await deletePath(p)
      return '（已删除 ' + p + '）'
    }
    if (name === 'run_command') {
      const cmd = String(args.command ?? '')
      const cwd = String(args.cwd ?? '')
      // 默认在用户主目录执行，而非应用安装目录；模型可在 cwd 里指定项目目录
      try {
        const r = await execAsync(cmd, { cwd: cwd || homedir(), timeout: 30_000, maxBuffer: 2 * 1024 * 1024 })
        const out = (r.stdout || '') + (r.stderr ? '\n[stderr]\n' + r.stderr : '')
        return out.trim() ? truncate(out, 100000) : '（命令执行完毕，无输出）'
      } catch (e) {
        // 非零退出：exec 会 reject，但错误对象仍带 stdout/stderr，别把 stdout 丢掉
        const err = e as { stdout?: string; stderr?: string; code?: number | string; message?: string }
        const pieces = [err.stdout, err.stderr ? '[stderr] ' + err.stderr : ''].filter((s) => s && s.trim())
        const body = pieces.join('\n').trim()
        const codeMsg = err.code != null ? '，退出码 ' + err.code : ''
        const msg = err.message ? String(err.message).split('\n')[0] : '未知错误'
        return (body ? truncate(body, 100000) + '\n' : '') + '（命令执行失败' + codeMsg + '：' + msg + '）'
      }
    }
    if (name === 'remember') {
      const f = await addMemoryFact(String(args.text ?? ''))
      return '（已记住：' + f.text + '）'
    }
    if (name === 'recall') {
      const facts = await searchMemoryFacts(String(args.query ?? ''))
      if (facts.length === 0) return '（没有相关记忆）'
      return facts.slice(0, 50).map((f) => '- ' + f.text).join('\n')
    }
    if (name === 'update_tasks') {
      const raw = Array.isArray(args.tasks) ? args.tasks : []
      const items = raw
        .map((t) => {
          const o = t as { title?: unknown; status?: unknown }
          const st: 'pending' | 'in_progress' | 'done' = o.status === 'done' ? 'done' : o.status === 'in_progress' ? 'in_progress' : 'pending'
          return { title: String(o.title ?? '').trim(), status: st }
        })
        .filter((x) => x.title)
      const saved = await replaceAgentTasks(items)
      return '（已更新任务清单：' + saved.length + ' 项）'
    }
    return '（未知工具：' + name + '）'
  } catch (e) {
    return '（工具执行失败：' + String((e as Error).message) + '）'
  }
}

function prepareTool(name: string, args: Record<string, unknown>): { title: string; detail: string } {
  if (name === 'edit_file') return { title: '修改文件', detail: '文件：' + String(args.path ?? '') + '\n\n--- 替换前 ---\n' + String(args.oldText ?? '') + '\n\n+++ 替换为 +++\n' + String(args.newText ?? '') }
  if (name === 'create_file') return { title: '新建文件', detail: '文件：' + String(args.path ?? '') + '\n\n' + String(args.content ?? '') }
  if (name === 'delete_file') return { title: '删除文件', detail: '文件：' + String(args.path ?? '') }
  if (name === 'run_command') return { title: '执行命令', detail: String(args.command ?? '') + (args.cwd ? '\n\n工作目录：' + String(args.cwd) : '') }
  return { title: name, detail: JSON.stringify(args) }
}

// 审批等待器
interface Waiting { resolve: (ok: boolean) => void }
const waiters = new Map<string, Waiting>()
let apSeq = 0
function makeApproval(): { id: string; promise: Promise<boolean> } {
  const id = 'ap-' + ++apSeq
  const promise = new Promise<boolean>((resolve) => waiters.set(id, { resolve }))
  return { id, promise }
}
export function resolveApproval(id: string, ok: boolean): void {
  const w = waiters.get(id)
  if (w) { waiters.delete(id); w.resolve(ok) }
}

const pending = new Map<string, AbortController>()
export function cancelAgent(reqId: string): void {
  pending.get(reqId)?.abort()
}

function isCancelled(reqId: string): boolean {
  return pending.get(reqId)?.signal.aborted === true
}

export function startAgent(
  reqId: string,
  messages: AiMessage[],
  autoApprove: boolean,
  pluginTools: ToolDef[],
  onEvent: (ev: Omit<AgentEvent, 'reqId'>) => void,
  onDone: (text: string) => void,
  onError: (message: string) => void,
  onToolExec?: (name: string, args: Record<string, unknown>) => Promise<string>
): void {
  void (async () => {
    const ac = new AbortController()
    pending.set(reqId, ac)
    try {
      const cfg = await getAiConfig()
      if (!isAiConfigured(cfg)) throw new Error('未配置 AI：请在设置里填写 apiKey')
      if (cfg.provider === 'ollama') throw new Error('Agent 需要支持 function-calling 的模型（如 DeepSeek / 千问）。请先在设置里切换为云端模型。')

      interface WireMessage {
        role: string
        content: string | unknown[] | null
        tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
        tool_call_id?: string
      }
      // 自动注入最近长期记忆，让 Agent 无需手动 recall 也能参考用户偏好/约定
      let memoryCtx = ''
      try {
        const recent = await searchMemoryFacts('')
        if (recent.length > 0) {
          memoryCtx = '\n\n【你的长期记忆（用户偏好/技术栈/项目约定，回答时自动参考）】\n' + recent.slice(0, 50).map((f) => '- ' + f.text).join('\n')
        }
      } catch {
        /* 忽略记忆加载失败 */
      }
      // 合并渲染层注入的「当前项目/当前文件/当前选区」上下文（渲染层以 system 消息传入），
      // 避免出现两条 system 导致上下文被 API 忽略
      let rendererCtx = ''
      const userMsgs = messages.filter((m) => {
        if (m.role === 'system') {
          rendererCtx += '\n\n' + m.content
          return false
        }
        return true
      })
      const conv: WireMessage[] = [
        { role: 'system', content: SYSTEM_PROMPT + memoryCtx + rendererCtx },
        ...userMsgs.map((m) => ({ role: m.role, content: m.content }))
      ]
      const allTools: ToolDef[] = [...TOOLS, ...(pluginTools ?? [])]

      for (let step = 0; step < 50; step++) {
        if (isCancelled(reqId)) { onError('已停止'); return }
        const primary = getAgentModel(cfg)
        const fallback = getAgentFallbackModel(cfg)
        const streamDelta = (d: string): void => onEvent({ type: 'delta', text: d })
        let r: Awaited<ReturnType<typeof streamChatWithTools>>
        try {
          r = await streamChatWithTools(cfg, conv as unknown[], allTools, streamDelta, primary, ac.signal)
        } catch (e) {
          if (isCancelled(reqId)) { onError('已停止'); return }
          // 工具调用失败时自动降级到回退模型（如补全模型 deepseek-chat），提升可靠性
          if (fallback && fallback !== primary) {
            r = await streamChatWithTools(cfg, conv as unknown[], allTools, streamDelta, fallback, ac.signal)
          } else {
            throw e
          }
        }

        if (r.toolCalls.length > 0) {
          conv.push({
            role: 'assistant',
            content: r.content,
            tool_calls: r.toolCalls.map((t) => ({ id: t.id, type: 'function' as const, function: { name: t.name, arguments: t.arguments } }))
          })
          for (const t of r.toolCalls) {
            onEvent({ type: 'tool_call', name: t.name, args: t.arguments })
            let parsed: Record<string, unknown> = {}
            try { parsed = JSON.parse(t.arguments) as Record<string, unknown> } catch { /* keep {} */ }

            let result: string
            const isPluginTool = (pluginTools ?? []).some((p) => p.name === t.name)
            if (isPluginTool && onToolExec) {
              result = await onToolExec(t.name, parsed)
            } else if (DANGEROUS.has(t.name) && !autoApprove) {
              const info = prepareTool(t.name, parsed)
              const ap = makeApproval()
              onEvent({ type: 'approval', approvalId: ap.id, tool: t.name, title: info.title, detail: info.detail })
              // 与取消信号竞速：取消/中止时 resolve(false)，避免审批永不返回导致 Agent 挂死
              const ok = await Promise.race([
                ap.promise,
                new Promise<boolean>((resolve) => {
                  const done = (v: boolean): void => {
                    waiters.delete(ap.id) // 取消路径也要清掉 waiter，避免泄漏
                    resolve(v)
                  }
                  if (ac.signal.aborted) done(false)
                  else ac.signal.addEventListener('abort', () => done(false), { once: true })
                })
              ])
              if (isCancelled(reqId)) { onError('已停止'); return }
              if (!ok) result = '（用户拒绝执行 ' + t.name + '）'
              else result = await executeTool(reqId, t.name, parsed)
            } else {
              result = await executeTool(reqId, t.name, parsed)
            }
            onEvent({ type: 'tool_result', name: t.name, result: truncate(result, 300000) })
            conv.push({ role: 'tool', tool_call_id: t.id, content: result })
          }
          continue
        }

        const text = r.content ?? ''
        // 内容已通过流式 delta 输出，这里只收尾
        onDone(text)
        notify('Agent 完成', text)
        return
      }
      onDone('（已达到最大工具轮数，已停止）')
    } catch (e) {
      const err = e as Error
      const msg = err?.name === 'AbortError' ? '已停止' : String(err?.message ?? e)
      onError(msg)
      notify('Agent 出错', msg)
    } finally {
      pending.delete(reqId)
    }
  })()
}