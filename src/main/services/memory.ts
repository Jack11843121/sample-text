import { app } from 'electron'
import { promises as fs } from 'fs'
import { writeFileAtomic } from './atomicWrite'
import { join, dirname } from 'path'

export interface MemoryFact {
  id: string
  text: string
  createdAt: number
}

// 长期记忆上限：防止无限增长导致文件/加载变慢
const MAX_FACTS = 1000

function memoryPath(): string {
  return join(app.getPath('userData'), 'sample-text', 'agent-memory.json')
}

async function readFacts(): Promise<MemoryFact[]> {
  try {
    const raw = await fs.readFile(memoryPath(), 'utf8')
    const arr = JSON.parse(raw) as MemoryFact[]
    return Array.isArray(arr) ? arr.slice(0, MAX_FACTS) : []
  } catch {
    return []
  }
}

async function writeFacts(facts: MemoryFact[]): Promise<void> {
  const p = memoryPath()
  await fs.mkdir(dirname(p), { recursive: true })
  await writeFileAtomic(p, JSON.stringify(facts.slice(0, MAX_FACTS), null, 2) + '\n')
}

/** 最新在前，供 UI/工具友好读取 */
export async function listMemoryFacts(): Promise<MemoryFact[]> {
  const facts = await readFacts()
  return facts.slice().reverse()
}

export async function addMemoryFact(text: string): Promise<MemoryFact> {
  const t = text.trim()
  if (!t) throw new Error('记忆内容为空')
  const facts = await readFacts()
  const dup = facts.find((f) => f.text === t)
  if (dup) return dup
  const fact: MemoryFact = { id: 'm' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), text: t, createdAt: Date.now() }
  facts.push(fact)
  // 超出上限时丢弃最旧的
  await writeFacts(facts.length > MAX_FACTS ? facts.slice(facts.length - MAX_FACTS) : facts)
  return fact
}

export async function removeMemoryFact(id: string): Promise<void> {
  const facts = await readFacts()
  await writeFacts(facts.filter((f) => f.id !== id))
}

export async function replaceMemoryFacts(facts: MemoryFact[]): Promise<void> {
  const arr = Array.isArray(facts) ? facts.filter((f) => f && f.text) : []
  await writeFacts(arr)
}

export async function searchMemoryFacts(query: string): Promise<MemoryFact[]> {
  const facts = await readFacts()
  const q = query.trim()
  if (!q) return facts.slice().reverse().slice(0, 30)
  const kws = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (kws.length === 0) return facts.slice().reverse().slice(0, 30)
  return facts
    .map((f) => {
      const lc = f.text.toLowerCase()
      const hits = kws.filter((k) => lc.includes(k)).length
      return { f, hits }
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits || b.f.createdAt - a.f.createdAt)
    .map((x) => x.f)
    .slice(0, 50)
}