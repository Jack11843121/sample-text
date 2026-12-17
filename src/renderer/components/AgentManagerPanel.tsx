import { useEffect, useState } from 'react'
import { store, useAppState } from '../store'
import { promptText } from '../features/prompt'
import { isAgentAutoApprove } from '../features/ai'
import type { AgentTask, Delegation, MemoryFact } from '@shared/types'

const api = window.sampleText

type Tab = 'memory' | 'tasks' | 'deleg' | 'sync'

export function AgentManagerPanel() {
  const state = useAppState()
  const open = state.ui.agentManagerOpen
  const auto = isAgentAutoApprove()

  const [tab, setTab] = useState<Tab>('memory')
  const [facts, setFacts] = useState<MemoryFact[]>([])
  const [memInput, setMemInput] = useState('')
  const [tasks, setTasks] = useState<AgentTask[]>([])
  const [delegs, setDelegs] = useState<Delegation[]>([])
  const [delegInput, setDelegInput] = useState('')
  const [delegInterval, setDelegInterval] = useState(0)

  function loadAll(): void {
    void api.memoryList().then(setFacts).catch(() => {})
    void api.listAgentTasks().then(setTasks).catch(() => {})
    void api.listDelegations().then(setDelegs).catch(() => {})
  }

  useEffect(() => {
    if (open) loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  async function doSyncExport(): Promise<void> {
    const pass = await promptText('设置一个同步密码（用于加密导出，务必记住它）：')
    if (!pass) return
    try {
      const blob = await api.exportSync(pass)
      const dest = await api.saveDialog('sample-text-sync.txt')
      if (dest.canceled || !dest.path) return
      await api.writeFile(dest.path, blob)
      store.notify('已导出加密备份 → 请上传到云盘', 8000)
    } catch (e) {
      store.notify('导出失败：' + String((e as Error)?.message ?? e), 6000)
    }
  }
  async function doSyncImport(): Promise<void> {
    const r = await api.openDialog()
    if (r.canceled || !r.paths?.length) return
    const pass = await promptText('输入同步密码：')
    if (!pass) return
    try {
      const file = await api.readFile(r.paths[0])
      const res = await api.importSync(pass, file.content)
      store.notify('已恢复：记忆 ' + res.memory + ' 条 · 任务 ' + res.tasks + ' 条 · 对话 ' + res.history + ' 条', 8000)
      loadAll()
    } catch (e) {
      store.notify('导入失败：' + String((e as Error)?.message ?? e), 6000)
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'memory', label: '🧠 记忆' },
    { id: 'tasks', label: '📋 任务' },
    { id: 'deleg', label: '🎯 委派' },
    { id: 'sync', label: '🔒 同步' }
  ]

  return (
    <div className="ai-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) store.setAgentManagerOpen(false) }}>
      <div className="settings-panel am-panel">
        <div className="settings-head">
          <span>Agent 工具箱</span>
          <button className="ai-close no-drag" onClick={() => store.setAgentManagerOpen(false)}>×</button>
        </div>
        <div className="am-tabs">
          {tabs.map((t) => (
            <button key={t.id} className={tab === t.id ? 'am-tab active' : 'am-tab'} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        <div className="am-body">
          {tab === 'memory' ? (
            <>
              {facts.length === 0 ? <div className="ai-memory-empty">暂无记忆。Agent 对话时会自动用 remember 记下你的偏好。</div> : facts.map((f) => (
                <div key={f.id} className="ai-memory-item">
                  <span className="ai-memory-text">{f.text}</span>
                  <button className="ai-close" onClick={() => void api.memoryRemove(f.id).then(loadAll)}>×</button>
                </div>
              ))}
              <div className="am-inputrow">
                <input className="ai-input" placeholder="添加一条记忆，回车保存…" value={memInput}
                  onChange={(e) => setMemInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && memInput.trim()) { void api.memoryAdd(memInput.trim()).then(() => { setMemInput(''); loadAll() }) } }} />
              </div>
            </>
          ) : null}
          {tab === 'tasks' ? (
            <>
              {tasks.length === 0 ? <div className="ai-memory-empty">暂无任务。Agent 做多步任务会用 update_tasks 列计划。</div> : tasks.map((t) => (
                <div key={t.id} className="ai-memory-item">
                  <span className={'ai-task-dot ' + t.status}>{t.status === 'pending' ? '○' : t.status === 'in_progress' ? '◐' : '●'}</span>
                  <span className="ai-memory-text" style={t.status === 'done' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{t.title}</span>
                </div>
              ))}
            </>
          ) : null}
          {tab === 'deleg' ? (
            <>
              {delegs.length === 0 ? <div className="ai-memory-empty">暂无委派。输入一个目标，Agent 后台排队执行。</div> : delegs.map((d) => {
                const icon = d.status === 'queued' ? '⏳' : d.status === 'running' ? '⏱️' : d.status === 'done' ? '✅' : '❌'
                return (
                  <div key={d.id} className="ai-memory-item">
                    <span style={{ fontSize: 13 }}>{icon}</span>
                    <span className="ai-memory-text">{d.goal}{d.intervalMinutes ? <span style={{ color: 'var(--accent)' }}> 🔁每{d.intervalMinutes}分</span> : null}{d.error ? <span style={{ color: '#e05353' }}> {d.error}</span> : null}</span>
                    {d.status === 'queued' ? <button className="ai-close" onClick={() => void api.cancelDelegation(d.id).then(loadAll)}>×</button> : null}
                  </div>
                )
              })}
              <div className="am-inputrow">
                <input className="ai-input" placeholder="委派目标，回车执行…" value={delegInput}
                  onChange={(e) => setDelegInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && delegInput.trim()) { void api.enqueueDelegation(delegInput.trim(), auto, delegInterval).then(() => { setDelegInput(''); loadAll() }) } }} />
                <input className="ai-input" style={{ width: 90, flex: 'none', marginLeft: 6 }} type="number" min={0} placeholder="每N分" title="每 N 分钟重复(0=只跑一次)" value={delegInterval || ''} onChange={(e) => setDelegInterval(parseInt(e.target.value, 10) || 0)} />
              </div>
            </>
          ) : null}
          {tab === 'sync' ? (
            <>
              <div className="ai-memory-empty">把记忆 / 任务 / 会话历史打包成 AES-256 加密文件，上传到任意云盘，换设备导入即可恢复。</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button className="ai-apply" style={{ flex: 1 }} onClick={() => void doSyncExport()}>⬇ 导出加密备份</button>
                <button className="ai-copy" style={{ flex: 1 }} onClick={() => void doSyncImport()}>⬆ 导入恢复</button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}