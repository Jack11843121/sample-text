import { useState } from 'react'
import { store } from '../store'
import { promptPassword } from '../features/prompt'
import { t, useLang } from '../i18n'
import type { RemoteEntry, SftpConnectOpts } from '@shared/types'

const api = window.sampleText

export interface SshHost {
  name: string
  host: string
  user: string
  port: number
  keyPath?: string
}

function loadHosts(): SshHost[] {
  try {
    const raw = localStorage.getItem('sample-text.ssh-hosts')
    return raw ? (JSON.parse(raw) as SshHost[]) : []
  } catch {
    return []
  }
}

export default function SftpPanel() {
  useLang()
  const hosts = loadHosts()
  const [connId, setConnId] = useState<string | null>(null)
  const [connName, setConnName] = useState('')
  const [path, setPath] = useState('.')
  const [entries, setEntries] = useState<RemoteEntry[]>([])
  const [busy, setBusy] = useState(false)

  async function refresh(cid: string, p: string): Promise<void> {
    setBusy(true)
    try {
      const list = await api.sftpList(cid, p)
      setEntries(list)
    } catch (e) {
      store.notify('列目录失败：' + String((e as Error)?.message ?? e))
    } finally {
      setBusy(false)
    }
  }

  async function connect(h: SshHost): Promise<void> {
    const cid = h.user + '@' + h.host + ':' + h.port
    const password = await promptPassword('连接 ' + h.name + ' — 密码（用密钥可留空）：', '')
    if (password === null) return
    const opts: SftpConnectOpts = { host: h.host, port: h.port, username: h.user, password: password || undefined, keyPath: h.keyPath || undefined }
    setBusy(true)
    try {
      await api.sftpConnect(cid, opts)
      setConnId(cid)
      setConnName(h.name)
      setPath('.')
      await refresh(cid, '.')
    } catch (e) {
      store.notify('连接失败：' + String((e as Error)?.message ?? e))
      setBusy(false)
    }
  }

  async function enter(dir: string): Promise<void> {
    if (!connId) return
    const np = path === '.' ? dir : path.replace(/\/$/, '') + '/' + dir
    setPath(np)
    await refresh(connId, np)
  }

  async function goUp(): Promise<void> {
    if (!connId || path === '.' || path === '/') return
    const np = path.replace(/\/[^/]*$/, '') || '/'
    setPath(np)
    await refresh(connId, np)
  }

  async function upload(): Promise<void> {
    if (!connId) return
    const r = await api.openDialog()
    const local = r?.paths?.[0]
    if (!local) return
    const base = local.split(/[/\\]/).pop() ?? 'file'
    const remote = (path === '.' || path === '/' ? '' : path.replace(/\/$/, '') + '/') + base
    setBusy(true)
    try {
      await api.sftpUpload(connId, local, remote)
      store.notify('已上传 ' + base)
      await refresh(connId, path)
    } catch (e) {
      store.notify('上传失败：' + String((e as Error)?.message ?? e))
    } finally {
      setBusy(false)
    }
  }

  async function download(file: string): Promise<void> {
    if (!connId) return
    const r = await api.saveDialog(file)
    if (r.canceled || !r.path) return
    const remote = (path === '.' || path === '/' ? '' : path.replace(/\/$/, '') + '/') + file
    setBusy(true)
    try {
      await api.sftpDownload(connId, remote, r.path)
      store.notify('已下载到 ' + r.path)
    } catch (e) {
      store.notify('下载失败：' + String((e as Error)?.message ?? e))
    } finally {
      setBusy(false)
    }
  }

  if (!connId) {
    return (
      <div className="notes-body">
        <div className="notes-toolbar"><span className="muted" style={{ fontSize: 12 }}>{t('sftp_choose_host')}</span></div>
        {hosts.length === 0 ? (
          <div className="find-count" style={{ padding: 16 }}>{t('sftp_no_host')}</div>
        ) : (
          hosts.map((h) => (
            <div key={h.host + h.user} className="bookmark-item" style={{ cursor: 'pointer' }} onClick={() => void connect(h)}>
              <span className="bookmark-file">📁 {h.name}（{h.user}@{h.host}:{h.port}）</span>
              <span className="bookmark-path">{t('sftp_connect_hint')}</span>
            </div>
          ))
        )}
      </div>
    )
  }

  return (
    <div className="wb-body notes-body" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="notes-toolbar">
        <button className="find-replace-all" onClick={() => void goUp()} title="{t('sftp_up')}">⬆ {t('sftp_up')}</button>
        <button className="find-replace-all" onClick={() => void upload()} disabled={busy}>⬆ {t('sftp_upload')}</button>
        <button className="find-replace-all" onClick={() => { void api.sftpDisconnect(connId); setConnId(null) }}>断开</button>
        <span className="muted" style={{ fontSize: 12 }}>{connName}：{path}</span>
      </div>
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {busy && entries.length === 0 ? <div className="find-count" style={{ padding: 16 }}>{t('sftp_reading')}</div> : null}
        {entries.map((e) => (
          <div key={e.name} className="bookmark-item" style={{ cursor: 'pointer' }}
            onClick={() => (e.isDir ? void enter(e.name) : void download(e.name))}>
            <span className="bookmark-file">{e.isDir ? '📂' : '📄'} {e.name}</span>
            <span className="bookmark-path">{e.isDir ? '打开' : (e.size > 1024 ? (e.size / 1024 / 1024).toFixed(1) + ' MB' : e.size + ' B')}</span>
          </div>
        ))}
        {!busy && entries.length === 0 ? <div className="find-count" style={{ padding: 16 }}>{t('sftp_empty')}</div> : null}
      </div>
    </div>
  )
}