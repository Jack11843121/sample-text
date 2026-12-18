import { app } from 'electron'
import { promises as fs } from 'fs'
import { writeFileAtomic } from './atomicWrite'
import { join, dirname } from 'path'

function historyPath(): string {
  return join(app.getPath('userData'), 'sample-text', 'chat-history.json')
}

// 历史上限：防止文件无限增长、启动加载变慢
const MAX_MESSAGES = 400

/** 加载最近一次 AI 助手会话（扁平消息数组），最多最近 MAX_MESSAGES 条 */
export async function loadChatHistory(): Promise<unknown[]> {
  try {
    const raw = await fs.readFile(historyPath(), 'utf8')
    const arr = JSON.parse(raw) as unknown[]
    if (!Array.isArray(arr)) return []
    return arr.length > MAX_MESSAGES ? arr.slice(arr.length - MAX_MESSAGES) : arr
  } catch {
    return []
  }
}

export async function saveChatHistory(messages: unknown[]): Promise<void> {
  const p = historyPath()
  await fs.mkdir(dirname(p), { recursive: true })
  const arr = Array.isArray(messages) ? messages : []
  const trimmed = arr.length > MAX_MESSAGES ? arr.slice(arr.length - MAX_MESSAGES) : arr
  await writeFileAtomic(p, JSON.stringify(trimmed, null, 2) + '\n')
}