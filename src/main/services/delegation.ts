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

function emit(): void {
  for (const l of listeners) l()
}

export function subscribeDelegations(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function listDelegations(): Delegation[] {
  return items
}

/** 委派一个目标：入队，后台顺序执行（不阻塞聊天），完成后 startAgent 会弹系统通知 */
export function enqueueDelegation(goal: string, autoApprove: boolean, intervalMinutes = 0): Delegation {
  const d: Delegation = { id: 'd' + ++seq + '-' + Date.now(), goal: goal.trim(), status: 'queued', intervalMinutes: intervalMinutes > 0 ? intervalMinutes : undefined, createdAt: Date.now(), updatedAt: Date.now() }
  items.unshift(d)
  emit()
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
            d.result = text
            d.updatedAt = Date.now()
            emit()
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
            resolve()
          }
        )
      })
    }
  } finally {
    processing = false
  }
}