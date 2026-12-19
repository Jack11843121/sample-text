import { Client, type SFTPWrapper } from 'ssh2'
import { readFileSync, existsSync } from 'fs'
import os from 'os'
import { join } from 'path'
import type { SftpConnectOpts, RemoteEntry } from '@shared/types'

export type { SftpConnectOpts, RemoteEntry }

interface SftpConn {
  client: Client
  sftp: SFTPWrapper
}

const conns = new Map<string, SftpConn>()

/** 自动挑一个默认私钥（无需用户每次填） */
function defaultPrivateKey(): string | undefined {
  const home = os.homedir()
  for (const f of ['.ssh/id_ed25519', '.ssh/id_rsa', '.ssh/id_ecdsa', '.ssh/id_dsa']) {
    const p = join(home, f)
    if (existsSync(p)) {
      try { return readFileSync(p, 'utf8') } catch { /* 忽略 */ }
    }
  }
  return undefined
}

export function sftpDisconnect(connId: string): void {
  const c = conns.get(connId)
  conns.delete(connId)
  if (c) {
    try { c.client.end() } catch { /* 忽略 */ }
  }
}

export function connectSftp(connId: string, opts: SftpConnectOpts): Promise<void> {
  return new Promise((resolve, reject) => {
    sftpDisconnect(connId)
    const client = new Client()
    const auth: Record<string, unknown> = {
      host: opts.host,
      port: opts.port && opts.port > 0 ? opts.port : 22,
      username: opts.username,
      readyTimeout: 15000
    }
    if (opts.password) auth.password = opts.password
    if (opts.privateKey) {
      auth.privateKey = opts.privateKey
    } else if (opts.keyPath) {
      try { auth.privateKey = readFileSync(opts.keyPath, 'utf8') } catch { /* 读不到则走默认 */ }
    }
    // 无密码/无密钥时，尝试默认私钥（id_rsa/id_ed25519 等）
    if (!opts.password && !auth.privateKey) {
      const k = defaultPrivateKey()
      if (k) auth.privateKey = k
    }

    let settled = false
    client.on('ready', () => {
      client.sftp((err, sftp) => {
        if (settled) return
        if (err) {
          settled = true
          client.end()
          reject(err)
        } else {
          settled = true
          conns.set(connId, { client, sftp })
          resolve()
        }
      })
    })
    client.on('error', (err) => {
      if (!settled) {
        settled = true
        reject(err)
      }
    })
    client.connect(auth)
  })
}

export function sftpList(connId: string, path: string): Promise<RemoteEntry[]> {
  return new Promise((resolve, reject) => {
    const c = conns.get(connId)
    if (!c) { reject(new Error('未建立 SFTP 连接')); return }
    c.sftp.readdir(path || '.', (err, list) => {
      if (err) { reject(err); return }
      const out: RemoteEntry[] = (list ?? []).map((f) => ({
        name: f.filename,
        isDir: (f.attrs as { isDirectory?: () => boolean }).isDirectory ? (f.attrs as { isDirectory: () => boolean }).isDirectory() : false,
        size: (f.attrs as { size?: number }).size ?? 0,
        mtime: (f.attrs as { mtime?: number }).mtime ?? 0
      }))
      resolve(out)
    })
  })
}

export function sftpMkdir(connId: string, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const c = conns.get(connId)
    if (!c) { reject(new Error('未建立 SFTP 连接')); return }
    c.sftp.mkdir(path, (err) => (err ? reject(err) : resolve()))
  })
}

export function sftpUpload(connId: string, local: string, remote: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const c = conns.get(connId)
    if (!c) { reject(new Error('未建立 SFTP 连接')); return }
    c.sftp.fastPut(local, remote, (err) => (err ? reject(err) : resolve()))
  })
}

export function sftpDownload(connId: string, remote: string, local: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const c = conns.get(connId)
    if (!c) { reject(new Error('未建立 SFTP 连接')); return }
    c.sftp.fastGet(remote, local, (err) => (err ? reject(err) : resolve()))
  })
}