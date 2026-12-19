import { useCallback, useEffect, useRef, useState } from 'react'
import { store, useAppState } from '../store'
import { openFile } from '../io'
import { promptText } from '../features/prompt'
import { sendAgentChat } from '../features/ai'
import type { TreeNode } from '@shared/types'
import type { Terminal } from '@xterm/xterm'
import XtermTerminal from './XtermTerminal'
import SftpPanel from './SftpPanel'

const api = window.sampleText

interface Session {
  id: string
  title: string
  kind: 'local' | 'ssh'
  command?: string
  args?: string[]
  cwd?: string
}

interface SshHost {
  name: string
  host: string
  user: string
  port: number
  keyPath?: string
}

function loadSshHosts(): SshHost[] {
  try {
    const raw = localStorage.getItem('sample-text.ssh-hosts')
    return raw ? (JSON.parse(raw) as SshHost[]) : []
  } catch {
    return []
  }
}

let seq = 0
function newId(): string {
  return 'term-' + ++seq + '-' + Date.now()
}

export function Workbench() {
  const state = useAppState()
  const open = state.ui.terminalOpen
  const cwd = state.folderPaths[0] ?? ''

  const [mainTab, setMainTab] = useState<'terminal' | 'sftp' | 'notes'>('terminal')
  const [sessions, setSessions] = useState<Session[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [sshHosts, setSshHosts] = useState<SshHost[]>(loadSshHosts)
  const [notes, setNotes] = useState<TreeNode[]>([])
  const [notesDir, setNotesDir] = useState<string>('')
  const [showSshForm, setShowSshForm] = useState(false)
  const activeTermRef = useRef<Terminal | null>(null)

  // 终端选中内容 → 发给 Agent 分析
  function askAgent(selection: string | null): void {
    store.setAiChatOpen(true)
    const sel = (selection ?? '').trim()
    sendAgentChat(sel ? '终端里选中了这段内容，帮我分析：\n```\n' + sel + '\n```' : '帮我分析一下当前终端输出，给个结论')
  }

  // 首次打开：建一个本地会话
  useEffect(() => {
    if (!open) return
    if (sessions.length === 0) {
      const id = newId()
      setSessions([{ id, title: '本地', kind: 'local', cwd }])
      setActiveId(id)
    }
    void loadNotes()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const loadNotes = useCallback(async (): Promise<void> => {
    try {
      const home = await api.homedir()
      const dir = home + '/sample-text-notes'
      setNotesDir(dir)
      try { await api.makeDirectory(dir) } catch { /* 已存在则忽略 */ }
      const list = await api.readDir(dir)
      setNotes(list.filter((n) => n.kind === 'file'))
    } catch { /* 忽略 */ }
  }, [])

  if (!open) return null

  function addLocal(): void {
    const id = newId()
    setSessions((s) => [...s, { id, title: '本地', kind: 'local', cwd }])
    setActiveId(id)
  }

  function connectSsh(host: SshHost): void {
    const id = newId()
    const target = (host.user ? host.user + '@' : '') + host.host
    const args = host.port && host.port !== 22 ? [target, '-p', String(host.port)] : [target]
    setSessions((s) => [...s, { id, title: host.name || target, kind: 'ssh', command: 'ssh', args, cwd }])
    setActiveId(id)
    setShowSshForm(false)
  }

  function closeSession(id: string): void {
    void api.terminalKill(id)
    setSessions((s) => {
      const next = s.filter((x) => x.id !== id)
      if (activeId === id) setActiveId(next[next.length - 1]?.id ?? null)
      return next
    })
  }

  async function newNote(): Promise<void> {
    const name = await promptText('笔记标题：', '笔记')
    if (!name || !name.trim()) return
    const path = notesDir + '/' + name.trim().replace(/\.md$/i, '') + '.md'
    await api.writeFile(path, '# ' + name.trim() + '\n\n')
    await loadNotes()
    void openFile(path)
  }

  const active = sessions.find((s) => s.id === activeId) ?? null

  return (
    <div className="panel workbench">
      <div className="panel-header">
        <div className="wb-tabs">
          <button className={'wb-tab' + (mainTab === 'terminal' ? ' active' : '')} onClick={() => setMainTab('terminal')}>💻 终端</button>
          <button className={'wb-tab' + (mainTab === 'sftp' ? ' active' : '')} onClick={() => setMainTab('sftp')}>📁 文件(SFTP)</button>
          <button className={'wb-tab' + (mainTab === 'notes' ? ' active' : '')} onClick={() => setMainTab('notes')}>📝 笔记</button>
        </div>
        <span className="panel-close no-drag" onClick={() => store.setTerminalOpen(false)}>×</span>
      </div>

      {mainTab === 'terminal' ? (
        <>
          <div className="wb-session-tabs">
            {sessions.map((s) => (
              <span key={s.id} className={'wb-session' + (s.id === activeId ? ' active' : '')} onClick={() => setActiveId(s.id)}>
                {s.kind === 'ssh' ? '🔌 ' : '💻 '}{s.title}
                <button className="wb-session-close" onClick={(e) => { e.stopPropagation(); closeSession(s.id) }}>×</button>
              </span>
            ))}
            <button className="wb-session-add" onClick={addLocal} title="新建本地终端">＋</button>
            <button className="wb-session-add" onClick={() => setShowSshForm(!showSshForm)} title="SSH 连接">🔌</button>
            <button className="wb-session-add" title="把终端选中内容发给 AI Agent" onClick={() => askAgent(activeTermRef.current?.getSelection() ?? null)}>🤖 问 Agent</button>
          </div>
          {showSshForm ? (
            <div className="wb-ssh-form">
              <SshForm hosts={sshHosts} onToggle={() => setShowSshForm(false)}
                onConnect={(h) => { setSshHosts((hs) => [h, ...hs.filter((x) => x.host !== h.host || x.user !== h.user)]); localStorage.setItem('sample-text.ssh-hosts', JSON.stringify([h, ...sshHosts.filter((x) => x.host !== h.host || x.user !== h.user)])); connectSsh(h) }} />
            </div>
          ) : null}
          <div className="wb-body">
            {active ? <XtermTerminal sessionId={active.id} command={active.command} args={active.args} cwd={active.cwd} onRegister={(t) => { activeTermRef.current = t }} /> : <div className="find-count" style={{ padding: 20 }}>点击「＋」新建本地终端，或「🔌」连接 SSH</div>}
          </div>
        </>
      ) : mainTab === 'sftp' ? (
        <SftpPanel />
      ) : (
        <div className="wb-body notes-body">
          <div className="notes-toolbar">
            <button className="find-replace-all" onClick={() => void newNote()}>＋ 新建笔记</button>
            <span className="muted" style={{ fontSize: 12 }}>{notesDir}</span>
          </div>
          {notes.length === 0 ? (
            <div className="find-count" style={{ padding: 16 }}>暂无笔记。点「＋ 新建笔记」开始。</div>
          ) : (
            notes.map((n) => (
              <div key={n.path} className="bookmark-item" style={{ cursor: 'pointer' }} onClick={() => void openFile(n.path)}>
                <span className="bookmark-file">📝 {n.name.replace(/\.md$/i, '')}</span>
                <span className="bookmark-path">{n.path}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

function SshForm({ hosts, onConnect, onToggle }: { hosts: SshHost[]; onConnect: (h: SshHost) => void; onToggle: () => void }) {
  const [host, setHost] = useState('')
  const [user, setUser] = useState('')
  const [port, setPort] = useState('22')
  const [keyPath, setKeyPath] = useState('')
  return (
    <div className="wb-ssh-form-inner">
      <input placeholder="主机 host（如 140.143.248.224）" value={host} onChange={(e) => setHost(e.target.value)} />
      <input placeholder="用户名 user（如 root）" value={user} onChange={(e) => setUser(e.target.value)} />
      <input placeholder="端口 22" value={port} onChange={(e) => setPort(e.target.value)} />
      <input placeholder="私钥路径(可选)" value={keyPath} onChange={(e) => setKeyPath(e.target.value)} />
      <button className="find-replace-all" disabled={!host.trim()} onClick={() => onConnect({ name: (user ? user + '@' : '') + host, host: host.trim(), user: user.trim(), port: parseInt(port, 10) || 22, keyPath: keyPath.trim() || undefined })}>连接</button>
      {hosts.length > 0 ? (
        <div className="wb-ssh-saved">
          {hosts.slice(0, 6).map((h) => (
            <button key={h.host + h.user} className="wb-ssh-saved-item" onClick={() => onConnect(h)}>🔌 {h.name}</button>
          ))}
        </div>
      ) : null}
    </div>
  )
}