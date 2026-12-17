import { app } from 'electron'
import { promises as fs } from 'fs'
import { join, dirname } from 'path'

function historyPath(): string {
  return join(app.getPath('userData'), 'sample-text', 'chat-history.json')
}

/** 加载最近一次 AI 助手会话（扁平消息数组） */
export async function loadChatHistory(): Promise<unknown[]> {
  try {
    const raw = await fs.readFile(historyPath(), 'utf8')
    const arr = JSON.parse(raw) as unknown[]
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

export async function saveChatHistory(messages: unknown[]): Promise<void> {
  const p = historyPath()
  await fs.mkdir(dirname(p), { recursive: true })
  await fs.writeFile(p, JSON.stringify(messages, null, 2) + '\n', 'utf8')
}