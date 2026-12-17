import { app } from 'electron'
import { promises as fs } from 'fs'
import { join, dirname } from 'path'

export interface MemoryFact {
  id: string
  text: string
  createdAt: number
}

function memoryPath(): string {
  return join(app.getPath('userData'), 'sample-text', 'agent-memory.json')
}

async function readFacts(): Promise<MemoryFact[]> {
  try {
    const raw = await fs.readFile(memoryPath(), 'utf8')
    const arr = JSON.parse(raw) as MemoryFact[]
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

async function writeFacts(facts: MemoryFact[]): Promise<void> {
  const p = memoryPath()
  await fs.mkdir(dirname(p), { recursive: true })
  await fs.writeFile(p, JSON.stringify(facts, null, 2) + '\n', 'utf8')
}

export async function listMemoryFacts(): Promise<MemoryFact[]> {
  return readFacts()
}

export async function addMemoryFact(text: string): Promise<MemoryFact> {
  const t = text.trim()
  if (!t) throw new Error('记忆内容为空')
  const facts = await readFacts()
  const dup = facts.find((f) => f.text === t)
  if (dup) return dup
  const fact: MemoryFact = { id: 'm' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), text: t, createdAt: Date.now() }
  facts.push(fact)
  await writeFacts(facts)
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
}