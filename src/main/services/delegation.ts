import { app } from 'electron'
import { promises as fs } from 'fs'
import { writeFileAtomic } from './atomicWrite'
import { join, dirname } from 'path'
import { startAgent } from './agent'

export interface Delegation {
  id: string
  goal: string
  status: 'queued' | 'running' | 'done' | 'error'
  intervalMinutes?: number
  result?: string
  error?: string
  createdAt: number
  updatedAt: number
}

const items: Delegation[] = []
const listeners = new Set<() => void>()
let seq = 0
let processing = false

// 委派记录上限：防止长期运行/周期任务无限堆积
const MAX_DELEGS = 300

function delegPath(): string {
  return join(app.getPath('userData'), 'sample-text', 'delegations.json')
}

async function persist(): Promise<void> {
  try {
    const p = delegPath()
    await fs.mkdir(dirname(p), { recursive: true })
    await writeFileAtomic(p, JSON.stringify(items))
  } catch {
    /* 忽略持久化失败 */
  }
}

/** 启动时恢复持久化的委派记录；在途任务标记为中断 */
export async function initDelegations(): Promise<void> {
  try {
    const raw = await fs.readFile(delegPath(), 'utf8')
    const arr = JSON.parse(raw) as Delegation[]
    if (Array.isArray(arr)) {
      for (const d of arr) {
        if (d.status === 'running' || d.status === 'queued') {
          d.status = 'error'
          d.error = '应用重启中断'
        }
        d.result = d.result && d.result.length > 400 ? d.result.slice(0, 400) + '…' : d.result
      }
      items.push(...arr.slice(0, MAX_DELEGS))
      seq = items.length
      emit()
    }
  } catch {
    /* 首次/损坏忽略 */
  }
}

function emit(): void {
  for (const l of listeners) l()
}

function trimItems(): void {
  // 超出上限时，先丢弃已结束(done/error)的
  if (items.length <= MAX_DELEGS) return
  for (let i = items.length - 1; i >= 0 && items.length > MAX_DELEGS; i--) {
    const s = items[i].status
    if (s === 'done' || s === 'error') items.splice(i, 1)
  }
  // 仍超限时，从最旧的头部丢弃，保留最新的进行中(queued/running)任务
  while (items.length > MAX_DELEGS) items.shift()
}

export function subscribeDelegations(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function listDelegations(): Delegation[] {
  return items.slice(0, 500)
}

/** 清除已结束（done/error/canceled）的委派记录 */
export function clearDoneDelegations(): number {
  const before = items.length
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].status !== 'queued' && items[i].status !== 'running') items.splice(i, 1)
  }
  if (items.length !== before) {
    emit()
    void persist()
  }
  return before - items.length
}

/** 委派一个目标：入队，后台顺序执行（不阻塞聊天），完成后 startAgent 会弹系统通知 */
export function enqueueDelegation(goal: string, autoApprove: boolean, intervalMinutes = 0): Delegation {
  const d: Delegation = { id: 'd' + ++seq + '-' + Date.now(), goal: goal.trim(), status: 'queued', intervalMinutes: intervalMinutes > 0 ? intervalMinutes : undefined, createdAt: Date.now(), updatedAt: Date.now() }
  items.unshift(d)
  trimItems()
  emit()
  void persist()
  void processQueue(autoApprove)
  return d
}

export function cancelDelegation(id: string): void {
  const d = items.find((x) => x.id === id)
  if (d && d.status === 'queued') {
    d.status = 'error'
    d.error = '已取消'
    d.updatedAt = Date.now()
    emit()
    void persist()
  }
}

async function processQueue(autoApprove: boolean): Promise<void> {
  if (processing) return
  processing = true
  try {
    for (;;) {
      const d = items.find((x) => x.status === 'queued')
      if (!d) break
      d.status = 'running'
      d.updatedAt = Date.now()
      emit()
      await new Promise<void>((resolve) => {
        startAgent(
          d.id,
          [{ role: 'user', content: d.goal }],
          autoApprove,
          [],
          () => {},
          (text) => {
            d.status = 'done'
            d.result = text.length > 400 ? text.slice(0, 400) + '…' : text
            d.updatedAt = Date.now()
            trimItems()
            emit()
            void persist()
            resolve()
            // 周期任务：完成后延迟再排自己
            if (d.intervalMinutes && d.intervalMinutes > 0) {
              setTimeout(() => {
                d.status = 'queued'
                d.result = undefined
                d.error = undefined
                d.updatedAt = Date.now()
                emit()
                void processQueue(autoApprove)
              }, d.intervalMinutes * 60_000)
            }
          },
          (err) => {
            d.status = 'error'
            d.error = err
            d.updatedAt = Date.now()
            emit()
            void persist()
            resolve()
          }
        )
      })
    }
  } finally {
    processing = false
  }
}