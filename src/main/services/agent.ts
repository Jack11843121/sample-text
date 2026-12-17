import type { AgentEvent, AiMessage } from '@shared/types'
import { getAiConfig, isAiConfigured, chatWithTools, type ToolDef } from './ai'
import { readFile, readDir } from './filesystem'
import { findInFiles } from './search'

const TOOLS: ToolDef[] = [
  {
    name: 'read_file',
    description: '读取指定文本文件的内容，返回正文。用于回答「某个文件里写了什么」这类问题。',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: '文件的绝对路径' } },
      required: ['path']
    }
  },
  {
    name: 'list_dir',
    description: '列出指定目录下的直接子项（文件与子目录名），用于了解目录结构。',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: '目录的绝对路径' } },
      required: ['path']
    }
  },
  {
    name: 'search_files',
    description: '在指定目录（含子目录）里按关键词搜索，返回匹配的文件路径、行号与行内容。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '要搜索的关键词' },
        path: { type: 'string', description: '要搜索的目录绝对路径' }
      },
      required: ['query', 'path']
    }
  }
]

const SYSTEM_PROMPT =
  '你是「智能文本」里的个人文本/代码助手，能回答用户关于其本地文件与项目的问题。\n' +
  '当问题需要查看文件时，请主动调用工具（read_file / list_dir / search_files），拿到结果后再作答。\n' +
  '规则：只依据工具返回的真实内容回答，不要臆造文件内容；回答用中文、简洁准确。'

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + '\n…(已截断)' : s
}

async function executeTool(name: string, args: Record<string, unknown>): Promise<string> {
  try {
    if (name === 'read_file') {
      const r = await readFile(String(args.path ?? ''))
      return r.content ? truncate(r.content, 8000) : '（空文件）'
    }
    if (name === 'list_dir') {
      const items = await readDir(String(args.path ?? ''))
      const lines = items.slice(0, 200).map((n) => n.name + (n.isDirectory ? '/' : ''))
      return lines.length ? lines.join('\n') : '（目录为空或不存在）'
    }
    if (name === 'search_files') {
      const hits = await findInFiles([String(args.path ?? '')], { query: String(args.query ?? '') })
      if (hits.length === 0) return '（无匹配）'
      return hits.slice(0, 30).map((h) => `${h.path}:${h.line}: ${h.text.trim()}`).join('\n')
    }
    return '（未知工具：' + name + '）'
  } catch (e) {
    return '（工具执行失败：' + String((e as Error).message) + '）'
  }
}

const pending = new Set<string>()

export function cancelAgent(reqId: string): void {
  pending.add(reqId)
}

export function startAgent(
  reqId: string,
  messages: AiMessage[],
  onEvent: (ev: Omit<AgentEvent, 'reqId'>) => void,
  onDone: (text: string) => void,
  onError: (message: string) => void
): void {
  void (async () => {
    try {
      const cfg = await getAiConfig()
      if (!isAiConfigured(cfg)) throw new Error('未配置 AI：请在设置里填写 apiKey')
      if (cfg.provider === 'ollama') throw new Error('Agent 需要支持 function-calling 的模型（如 DeepSeek / 千问）。Ollama 本地小模型暂不支持，请先切换为云端模型。')

      interface WireMessage {
        role: string
        content: string | null
        tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
        tool_call_id?: string
      }
      const conv: WireMessage[] = [
        { role: 'system', content: SYSTEM_PROMPT },
        ...messages.map((m) => ({ role: m.role, content: m.content }))
      ]

      for (let step = 0; step < 6; step++) {
        if (pending.has(reqId)) {
          onError('已停止')
          return
        }
        const r = await chatWithTools(cfg, conv as unknown[], TOOLS)

        if (r.toolCalls.length > 0) {
          conv.push({
            role: 'assistant',
            content: r.content,
            tool_calls: r.toolCalls.map((t) => ({ id: t.id, type: 'function' as const, function: { name: t.name, arguments: t.arguments } }))
          })
          for (const t of r.toolCalls) {
            onEvent({ type: 'tool_call', name: t.name, args: t.arguments })
            let parsed: Record<string, unknown> = {}
            try {
              parsed = JSON.parse(t.arguments) as Record<string, unknown>
            } catch {
              /* keep {} */
            }
            const result = await executeTool(t.name, parsed)
            onEvent({ type: 'tool_result', name: t.name, result: truncate(result, 4000) })
            conv.push({ role: 'tool', tool_call_id: t.id, content: result })
          }
          continue
        }

        const text = r.content ?? ''
        onEvent({ type: 'delta', text })
        onDone(text)
        return
      }
      onDone('（已达到最大工具轮数，已停止）')
    } catch (e) {
      onError(String((e as Error).message ?? e))
    } finally {
      pending.delete(reqId)
    }
  })()
}