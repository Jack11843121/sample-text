import { createCipheriv, createDecipheriv, randomBytes, pbkdf2Sync } from 'crypto'
import { listMemoryFacts, replaceMemoryFacts } from './memory'
import { listAgentTasks, replaceAgentTasks } from './tasks'
import { loadChatHistory, saveChatHistory } from './history'

const ALGO = 'aes-256-gcm'
const MAGIC = 'sm8' // 同步数据版本标记

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return pbkdf2Sync(passphrase, salt, 100_000, 32, 'sha256')
}

/** 把记忆 + 任务 + 会话历史打包成 AES-256-GCM 加密串（可放任意云盘同步） */
export async function exportSync(passphrase: string): Promise<string> {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = deriveKey(passphrase, salt)
  const payload = JSON.stringify({
    v: 1,
    at: Date.now(),
    memory: await listMemoryFacts(),
    tasks: await listAgentTasks(),
    history: await loadChatHistory()
  })
  const cipher = createCipheriv(ALGO, key, iv)
  const enc = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [MAGIC + salt.toString('base64'), iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join('.')
}

export interface SyncImportResult {
  memory: number
  tasks: number
  history: number
}

/** 解密并恢复同步数据 */
export async function importSync(passphrase: string, blob: string): Promise<SyncImportResult> {
  const parts = blob.trim().split('.')
  if (parts.length !== 4 || !parts[0].startsWith(MAGIC)) throw new Error('同步数据格式错误')
  const salt = Buffer.from(parts[0].slice(MAGIC.length), 'base64')
  const iv = Buffer.from(parts[1], 'base64')
  const tag = Buffer.from(parts[2], 'base64')
  const enc = Buffer.from(parts[3], 'base64')
  const key = deriveKey(passphrase, salt)
  const decipher = createDecipheriv(ALGO, key, iv)
  decipher.setAuthTag(tag)
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8')
  const p = JSON.parse(dec) as { memory?: unknown[]; tasks?: unknown[]; history?: unknown[] }

  const memory = Array.isArray(p.memory) ? (p.memory as { id?: string; text?: string; createdAt?: number }[]).filter((f) => f && f.text)
    .map((f, i) => ({ id: f.id || 'm' + Date.now() + '-' + i, text: f.text as string, createdAt: f.createdAt || Date.now() })) : []
  const tasks = Array.isArray(p.tasks) ? (p.tasks as { title?: string; status?: string }[]).filter((t) => t && t.title)
    .map((t) => {
      const st: 'pending' | 'in_progress' | 'done' = t.status === 'done' ? 'done' : t.status === 'in_progress' ? 'in_progress' : 'pending'
      return { title: t.title as string, status: st }
    }) : []
  const history = Array.isArray(p.history) ? p.history : []

  await replaceMemoryFacts(memory)
  await replaceAgentTasks(tasks)
  await saveChatHistory(history)
  return { memory: memory.length, tasks: tasks.length, history: history.length }
}