import { BrowserWindow, dialog, ipcMain, shell, clipboard, Menu } from 'electron'
import os from 'os'
import {
  readFile,
  writeFile,
  statInfo,
  readDir,
  tree,
  existsOk,
  listFiles,
  deletePath,
  makeDirectory,
  renamePath,
  watchPaths,
  readImageDataUrl,
  type FsChangeEvent
} from './services/filesystem'
import { readUserSettings, writeUserSettings, getUserSettingsPath, getUserKeymapPath } from './services/settings-store'
import { readProject, openFolderAsProject } from './services/project'
import { runBuild, cancelActiveBuild } from './services/build'
import { gitStatus, gitDiffLines, gitDiffText } from './services/git'
import { runTerminalCommand, spawnPtySession, writePtySession, resizePtySession, killPtySession, localShellCommand } from './services/terminal'
import { connectSftp, sftpList, sftpMkdir, sftpUpload, sftpDownload, sftpDisconnect, type SftpConnectOpts } from './services/sftp'
import { findInFiles, replaceInFiles } from './services/search'
import { getPackageRoots, scanResources, listPackages, fetchChannel, installPackage, removePackage } from './services/packages'
import { initAutoUpdater, checkForUpdates, quitAndInstall } from './services/updater'
import { readWorkspace, writeWorkspace } from './services/workspace'
import { startChat, cancelChat, complete } from './services/ai'
import { startAgent, cancelAgent, resolveApproval, undoAgent, hasAgentUndo } from './services/agent'
import { listMemoryFacts, addMemoryFact, removeMemoryFact } from './services/memory'
import { loadChatHistory, saveChatHistory } from './services/history'
import { listAgentTasks, replaceAgentTasks } from './services/tasks'
import { enqueueDelegation, listDelegations, cancelDelegation, clearDoneDelegations, initDelegations } from './services/delegation'
import { exportSync, importSync } from './services/sync'
import { resolveMarkdownImages } from './services/markdown'
import { IPC, type BuildResult, type BuildSystem, type SettingsDict, type GitState, type SearchOptions, type WorkspaceState, type AiMessage, type AiCompleteArgs, type AgentToolDef } from '@shared/types'
import type { FSWatcher } from 'chokidar'

let win: BrowserWindow | null = null
let fsWatcher: FSWatcher | null = null
let watchedPaths: string[] = []
let ipcHandlersRegistered = false

// 插件 agent 工具执行桥：主进程 → 渲染层 handler → 回传结果
const toolExecWaiters = new Map<string, (r: string) => void>()
let toolExecSeq = 0

function send(channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}

function handle<T>(channel: string, fn: (...args: never[]) => Promise<T> | T): void {
  ipcMain.handle(channel, (_event, ...args) => fn(...(args as never[])))
}

export function registerIpc(window: BrowserWindow): void {
  // 恢复启动前持久化的委派记录（在途任务标记中断）
  void initDelegations()
  win = window
  // ipcMain.handle 只能注册一次：macOS 上窗口关闭后再次 activate 会重建窗口，
  // 此处必须跳过重复注册，仅重绑当前窗口引用，否则抛「Attempted to register a second handler」。
  if (ipcHandlersRegistered) return
  ipcHandlersRegistered = true

  initAutoUpdater(send)

  // ---- 文件系统 ----
  handle('fs.readFile', (p: string) => readFile(p))
  handle('fs.writeFile', (p: string, content: string, opts) => writeFile(p, content, opts))
  handle('fs.stat', (p: string) => statInfo(p))
  handle('fs.readDir', (p: string, gitStatusMap) => readDir(p, gitStatusMap))
  handle('fs.tree', (p: string) => tree(p))
  handle('fs.exists', (p: string) => existsOk(p))
  handle('fs.listFiles', (root: string) => listFiles(root))
  handle('fs.delete', (path: string) => deletePath(path))
  handle('fs.mkdir', (path: string) => makeDirectory(path))
  handle('fs.rename', (oldPath: string, newPath: string) => renamePath(oldPath, newPath))
  handle('fs.readImageDataUrl', (p: string) => readImageDataUrl(p))

  // ---- 右键菜单 ----
  handle('menu.context', (entries: { id: string; label: string; danger?: boolean }[]) => {
    return new Promise<string | null>((resolve) => {
      const template = entries.map((e) => ({
        label: e.label,
        click: () => resolve(e.id)
      }))
      const menu = Menu.buildFromTemplate(template)
      menu.popup({ window: win ?? undefined, callback: () => resolve(null) })
    })
  })

  // ---- 对话框（不绑定窗口：macOS 上以独立浮窗形式，最稳） ----
  handle('dialog.openFile', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] })
    return { canceled: r.canceled, paths: r.filePaths }
  })
  handle('dialog.openFolder', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'multiSelections'] })
    return { canceled: r.canceled, paths: r.filePaths }
  })
  handle('dialog.save', async (defaultName?: string) => {
    const r = await dialog.showSaveDialog({ defaultPath: defaultName })
    return { canceled: r.canceled, path: r.filePath }
  })

  // ---- 项目 ----
  handle('project.load', (p?: string) => (p ? readProject(p) : null))
  handle('project.resolve', (folder: string) => openFolderAsProject(folder))
  handle('project.watch', (paths: string[]) => {
    watchedPaths = paths
    fsWatcher?.close()
    fsWatcher = null
    if (paths.length > 0) {
      fsWatcher = watchPaths(paths, (ev: FsChangeEvent) => {
        send(IPC.FS_CHANGED, ev)
      })
    }
  })

  // ---- 构建 ----
  let buildOutputBuf = ''
  handle('build.run', async (spec: BuildSystem, scope): Promise<BuildResult> => {
    buildOutputBuf = ''
    return await runBuild(spec, scope, (chunk: string) => {
      buildOutputBuf += chunk
      send(IPC.BUILD_OUTPUT, chunk)
    })
  })
  handle('build.cancel', () => {
    cancelActiveBuild()
  })

  // ---- git ----
  handle('git.status', (folder: string): Promise<GitState> => gitStatus(folder))
  handle('git.diffLines', (folder: string, file: string) => gitDiffLines(folder, file))
  handle('git.diffText', (folder: string, file: string) => gitDiffText(folder, file))
  handle('terminal.exec', (cmd: string, cwd: string) => runTerminalCommand(cmd, cwd))
  handle('terminal.spawn', (p: { sessionId: string; command?: string; args?: string[]; cwd?: string; cols?: number; rows?: number }) => {
    const s = p ?? {} as { sessionId?: string; command?: string; args?: string[]; cwd?: string; cols?: number; rows?: number }
    spawnPtySession(
      String(s.sessionId ?? ''),
      {
        command: s.command || localShellCommand(),
        args: s.args || [],
        cwd: s.cwd || '',
        cols: Number(s.cols) || 120,
        rows: Number(s.rows) || 30
      },
      (data) => send(IPC.TERMINAL_DATA, s.sessionId, data),
      () => {}
    )
  })
  handle('terminal.input', (sessionId: string, data: string) => { writePtySession(String(sessionId ?? ''), String(data ?? '')) })
  handle('terminal.resize', (sessionId: string, cols: number, rows: number) => { resizePtySession(String(sessionId ?? ''), Number(cols) || 0, Number(rows) || 0) })
  handle('terminal.kill', (sessionId: string) => { killPtySession(String(sessionId ?? '')) })
  handle('app.homedir', () => os.homedir())
  // ---- SFTP 文件传输 ----
  handle('sftp.connect', (connId: string, opts: SftpConnectOpts) => connectSftp(connId, opts))
  handle('sftp.list', (connId: string, path: string) => sftpList(connId, path))
  handle('sftp.mkdir', (connId: string, path: string) => sftpMkdir(connId, path))
  handle('sftp.upload', (connId: string, local: string, remote: string) => sftpUpload(connId, local, remote))
  handle('sftp.download', (connId: string, remote: string, local: string) => sftpDownload(connId, remote, local))
  handle('sftp.disconnect', (connId: string) => { sftpDisconnect(connId) })

  // ---- 全局搜索 ----
  handle('search.findInFiles', (folders: string[], opts: SearchOptions) => findInFiles(folders, opts))
  handle('search.replaceInFiles', (folders: string[], opts: SearchOptions, replacement: string) => replaceInFiles(folders, opts, replacement))

  // ---- 包系统 ----
  handle('packages.scan', (kinds: string[]) => scanResources(kinds))
  handle('packages.list', () => listPackages())
  handle('packages.roots', () => getPackageRoots())
  handle('packages.fetchChannel', (url: string) => fetchChannel(url))
  handle('packages.install', (name: string, source: string) => installPackage(name, source))
  handle('packages.remove', (name: string) => removePackage(name))

  // ---- 自动更新 ----
  handle('update.check', () => checkForUpdates())
  handle('update.quitAndInstall', () => quitAndInstall())

  // ---- AI ----
  handle('ai.chat', async (payload: { reqId: string; messages: AiMessage[] }) => {
    startChat(
      payload.reqId,
      payload.messages,
      (delta, thinking) => send(IPC.AI_STREAM, { reqId: payload.reqId, delta, thinking }),
      (text) => send(IPC.AI_DONE, { reqId: payload.reqId, text }),
      (message) => send(IPC.AI_ERROR, { reqId: payload.reqId, message })
    )
  })
  handle('ai.cancel', (reqId: string) => {
    cancelChat(reqId)
  })
  handle('agent.chat', (payload: { reqId: string; messages: AiMessage[]; autoApprove?: boolean; pluginTools?: AgentToolDef[] }) => {
    const onToolExec = (name: string, args: Record<string, unknown>): Promise<string> =>
      new Promise((resolve) => {
        const id = 'te-' + ++toolExecSeq
        toolExecWaiters.set(id, resolve)
        send(IPC.AGENT_TOOL_EXEC, { requestId: id, name, args })
        setTimeout(() => {
          const w = toolExecWaiters.get(id)
          if (w) { toolExecWaiters.delete(id); w('（插件工具执行超时）') }
        }, 30_000)
      })
    startAgent(
      payload.reqId,
      payload.messages,
      payload.autoApprove ?? false,
      payload.pluginTools ?? [],
      (ev) => send(IPC.AGENT_STREAM, { reqId: payload.reqId, ...ev }),
      (text) => send(IPC.AGENT_DONE, { reqId: payload.reqId, text }),
      (message) => send(IPC.AGENT_ERROR, { reqId: payload.reqId, message }),
      onToolExec
    )
  })
  handle('agent.toolResult', (payload: { requestId: string; result: string }) => {
    const w = toolExecWaiters.get(payload.requestId)
    if (w) { toolExecWaiters.delete(payload.requestId); w(payload.result) }
  })
  handle('agent.cancel', (reqId: string) => {
    cancelAgent(reqId)
  })
  handle('agent.approve', (payload: { approvalId: string; ok: boolean }) => {
    resolveApproval(payload.approvalId, payload.ok)
  })
  handle('agent.undo', () => undoAgent())
  handle('agent.hasUndo', () => hasAgentUndo())
  handle('memory.list', () => listMemoryFacts())
  handle('memory.add', (text: string) => addMemoryFact(text))
  handle('memory.remove', (id: string) => removeMemoryFact(id))
  handle('history.load', () => loadChatHistory())
  handle('history.save', (messages: unknown[]) => saveChatHistory(messages))
  handle('tasks.list', () => listAgentTasks())
  handle('tasks.update', (items: { title: string; status: 'pending' | 'in_progress' | 'done' }[]) => replaceAgentTasks(items))
  handle('delegation.enqueue', (payload: { goal: string; autoApprove: boolean; intervalMinutes?: number }) => enqueueDelegation(payload.goal, payload.autoApprove, payload.intervalMinutes ?? 0))
  handle('delegation.list', () => listDelegations())
  handle('delegation.cancel', (id: string) => cancelDelegation(id))
  handle('delegation.clearDone', () => clearDoneDelegations())
  handle('sync.export', (passphrase: string) => exportSync(passphrase))
  handle('sync.import', (payload: { passphrase: string; blob: string }) => importSync(payload.passphrase, payload.blob))
  handle('ai.complete', async (args: AiCompleteArgs) => {
    const text = await complete(args.prompt, {
      model: args.model,
      temperature: args.temperature,
      maxTokens: args.maxTokens
    })
    return { text }
  })

  // ---- Markdown 本地图片解析 ----
  handle('markdown.images', (html: string, filePath: string) => resolveMarkdownImages(html, filePath))

  // ---- 设置 ----
  handle('settings.get', (): Promise<SettingsDict> => readUserSettings())
  handle('settings.set', (patch: SettingsDict) => writeUserSettings(patch))
  handle('settings.userPath', () => getUserSettingsPath())
  handle('settings.keymapPath', () => getUserKeymapPath())

  // ---- 工作区（会话） ----
  handle('workspace.load', (): Promise<WorkspaceState> => readWorkspace())
  handle('workspace.save', (ws: WorkspaceState) => writeWorkspace(ws))

  // ---- 拼写检查 ----
  handle('spellcheck.set', (enabled: boolean) => {
    const ses = win?.webContents.session ?? undefined
    if (!ses) return
    ses.setSpellCheckerEnabled(enabled)
    if (enabled) ses.setSpellCheckerLanguages(['en-US'])
  })

  // ---- 应用 ----
  handle('app.setTitle', (t: string) => {
    if (win && !win.isDestroyed()) win.setTitle(t)
  })
  handle('app.documentEdited', (edited: boolean) => {
    if (win && !win.isDestroyed()) win.setDocumentEdited(edited)
  })
  handle('app.openInNewWindow', (p?: string) => {
    openInNewWindow(p)
  })
  handle('app.showItemInFolder', (p: string) => {
    shell.showItemInFolder(p)
  })
  handle('app.copyPath', (p: string) => {
    clipboard.writeText(p)
  })
  handle('app.copyText', (t: string) => {
    clipboard.writeText(t)
  })
  // 同步确认框（Electron 里 window.confirm 不可靠，改用原生同步 dialog）
  ipcMain.on('dialog.confirm', (event, message: string) => {
    const r = dialog.showMessageBoxSync({
      type: 'question',
      title: '确认',
      message,
      buttons: ['确定', '取消'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    event.returnValue = r === 0
  })
  handle('app.revealInSidebar', (p: string) => {
    send(IPC.APP_OPEN_FILE, [p])
  })
}

async function openInNewWindow(path?: string): Promise<void> {
  const { createMainWindow } = await import('./index')
  // 简化：通过单实例锁，新窗口由 CLI 语义覆盖；此处聚焦并打开
  if (win && !win.isDestroyed()) {
    if (path) send(IPC.APP_OPEN_FILE, [path])
    win.focus()
    return
  }
  createMainWindow()
}