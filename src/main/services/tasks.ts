import { app } from 'electron'
import { promises as fs } from 'fs'
import { writeFileAtomic } from './atomicWrite'
import { join, dirname } from 'path'

export interface AgentTask {
  id: string
  title: string
  status: 'pending' | 'in_progress' | 'done'
}

function tasksPath(): string {
  return join(app.getPath('userData'), 'sample-text', 'agent-tasks.json')
}

export async function listAgentTasks(): Promise<AgentTask[]> {
  try {
    const raw = await fs.readFile(tasksPath(), 'utf8')
    const arr = JSON.parse(raw) as AgentTask[]
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

export async function replaceAgentTasks(items: { title: string; status: 'pending' | 'in_progress' | 'done' }[]): Promise<AgentTask[]> {
  const tasks: AgentTask[] = items.slice(0, 50).map((it, i) => ({
    id: 't' + Date.now() + '-' + i,
    title: String(it.title).slice(0, 200),
    status: it.status
  }))
  const p = tasksPath()
  await fs.mkdir(dirname(p), { recursive: true })
  await writeFileAtomic(p, JSON.stringify(tasks, null, 2) + '\n')
  return tasks
}