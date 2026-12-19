import { useEffect, useState } from 'react'
import { store, useAppState } from '../store'
import { t, useLang } from '../i18n'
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
  useLang()
  const open = state.ui.terminalOpen
  const cwd = state.folderPaths[0] ?? ''

  const [mainTab, setMainTab] = useState<'terminal' | 'sftp'>('terminal')
  const [sessions, setSessions] = useState<Session[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [sshHosts, setSshHosts] = useState<SshHost[]>(loadSshHosts)
  const [showSshForm, setShowSshForm] = useState(false)

  // 首次打开：建一个本地会话
  useEffect(() => {
    if (!open) return
    if (sessions.length === 0) {
      const id = newId()
      setSessions([{ id, title: t('local'), kind: 'local', cwd }])
      setActiveId(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  function addLocal(): void {
    const id = newId()
    setSessions((s) => [...s, { id, title: t('local'), kind: 'local', cwd }])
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

  const active = sessions.find((s) => s.id === activeId) ?? null

  return (
    <div className="panel workbench">
      <div className="panel-header">
        <div className="wb-tabs">
          <button className={'wb-tab' + (mainTab === 'terminal' ? ' active' : '')} onClick={() => setMainTab('terminal')}>💻 {t('wb_terminal')}</button>
          <button className={'wb-tab' + (mainTab === 'sftp' ? ' active' : '')} onClick={() => setMainTab('sftp')}>📁 {t('wb_sftp')}</button>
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
          </div>
          {showSshForm ? (
            <div className="wb-ssh-form">
              <SshForm hosts={sshHosts} onToggle={() => setShowSshForm(false)}
                onConnect={(h) => { setSshHosts((hs) => [h, ...hs.filter((x) => x.host !== h.host || x.user !== h.user)]); localStorage.setItem('sample-text.ssh-hosts', JSON.stringify([h, ...sshHosts.filter((x) => x.host !== h.host || x.user !== h.user)])); connectSsh(h) }} />
            </div>
          ) : null}
          <div className="wb-body">
            {active ? <XtermTerminal sessionId={active.id} command={active.command} args={active.args} cwd={active.cwd} /> : <div className="find-count" style={{ padding: 20 }}>{t('empty_prompt')}</div>}
          </div>
        </>
      ) : mainTab === 'sftp' ? (
        <SftpPanel />
      ) : null}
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