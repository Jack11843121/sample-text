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

  return (
    <div className="panel workbench">
      <div className="panel-header">
        <div className="wb-tabs">
          <button className={'wb-tab' + (mainTab === 'terminal' ? ' active' : '')} onClick={() => setMainTab('terminal')}>💻 {t('wb_terminal')}</button>
          <button className={'wb-tab' + (mainTab === 'sftp' ? ' active' : '')} onClick={() => setMainTab('sftp')}>📁 {t('wb_sftp')}</button>
        </div>
        <span className="panel-close no-drag" onClick={() => store.setTerminalOpen(false)}>×</span>
      </div>

      {/* 终端区：始终挂载，切到 SFTP 时仅隐藏(避免 SSH 会话被卸载杀掉导致重连) */}
      <div className="wb-area" style={{ display: mainTab === 'terminal' ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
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
          {sessions.length === 0 ? (
            <div className="find-count" style={{ padding: 20 }}>{t('empty_prompt')}</div>
          ) : (
            sessions.map((s) => (
              <div key={s.id} style={{ display: s.id === activeId ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                <XtermTerminal sessionId={s.id} command={s.command} args={s.args} cwd={s.cwd} />
              </div>
            ))
          )}
        </div>
      </div>
      {/* SFTP 区：始终挂载，切到终端时仅隐藏(保留连接与浏览状态) */}
      <div className="wb-area" style={{ display: mainTab === 'sftp' ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        <SftpPanel />
      </div>
    </div>
  )
}

function SshForm({ hosts, onConnect, onToggle }: { hosts: SshHost[]; onConnect: (h: SshHost) => void; onToggle: () => void }) {
  const [host, setHost] = useState('')
  const [user, setUser] = useState('')
  const [port, setPort] = useState('22')
  const [keyPath, setKeyPath] = useState('')
  const [name, setName] = useState('')
  return (
    <div className="wb-ssh-panel">
      <div className="wb-ssh-panel-head">
        <span>🔌 SSH 连接</span>
        <button className="wb-session-close" onClick={onToggle}>×</button>
      </div>
      {hosts.length > 0 ? (
        <div className="wb-ssh-saved-list">
          {hosts.slice(0, 8).map((h) => (
            <button key={h.host + h.user} className="wb-ssh-host" onClick={() => onConnect(h)}>
              <span className="wb-ssh-host-name">🔌 {h.name}</span>
              <span className="wb-ssh-host-detail">{h.user}@{h.host}:{h.port}{h.keyPath ? ' · 密钥' : ' · 密码'}</span>
              <span className="wb-ssh-host-go">连接 →</span>
            </button>
          ))}
        </div>
      ) : <div className="wb-ssh-empty">还没有保存的主机，下面新建一个。</div>}
      <div className="wb-ssh-fields">
        <label>名称(可选)<input placeholder="生产服" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>主机<input autoFocus placeholder="140.143.248.224" value={host} onChange={(e) => setHost(e.target.value)} /></label>
        <label>用户<input placeholder="root" value={user} onChange={(e) => setUser(e.target.value)} /></label>
        <label>端口<input placeholder="22" value={port} onChange={(e) => setPort(e.target.value)} /></label>
        <label>私钥路径(可选)<input placeholder="~/.ssh/id_rsa" value={keyPath} onChange={(e) => setKeyPath(e.target.value)} /></label>
      </div>
      <div className="wb-ssh-actions">
        <button className="find-replace-all" disabled={!host.trim()}
          onClick={() => onConnect({ name: (name.trim() || (user ? user + '@' : '') + host), host: host.trim(), user: user.trim(), port: parseInt(port, 10) || 22, keyPath: keyPath.trim() || undefined })}>
          ＋ 连接
        </button>
        <button className="ai-copy" onClick={onToggle}>取消</button>
      </div>
    </div>
  )
}