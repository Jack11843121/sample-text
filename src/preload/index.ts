import { contextBridge, ipcRenderer } from 'electron'
import type {
  AiCompleteArgs,
  AiCompleteResult,
  AiMessage,
  BuildSystem,
  ContextMenuEntry,
  Encoding,
  Eol,
  GitState,
  LineDiff,
  MarkdownImagesResult,
  MemoryFact,
  AgentTask,
  AgentToolDef,
  Delegation,
  SampleTextApi,
  OpenDialogResult,
  PackageMeta,
  PackagedResource,
  Platform,
  ProjectData,
  ReadFileResult,
  RemotePackage,
  SaveDialogResult,
  SearchHit,
  SearchOptions,
  SettingsDict,
  StatInfo,
  TreeNode,
  WorkspaceState,
  SftpConnectOpts,
  RemoteEntry
} from '@shared/types'

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args) as Promise<T>
}

const api: SampleTextApi = {
  platform: process.platform as Platform,
  version: '0.1.0',

  openDialog: () => invoke<OpenDialogResult>('dialog.openFile'),
  openFolderDialog: () => invoke<OpenDialogResult>('dialog.openFolder'),
  saveDialog: (defaultName?: string) => invoke<SaveDialogResult>('dialog.save', defaultName),

  readFile: (path: string) => invoke<ReadFileResult>('fs.readFile', path),
  writeFile: (path: string, content: string, opts?: { encoding?: Encoding; eol?: Eol }) =>
    invoke<void>('fs.writeFile', path, content, opts),
  stat: (path: string) => invoke<StatInfo>('fs.stat', path),
  readDir: (path: string) => invoke<TreeNode[]>('fs.readDir', path),
  tree: (path: string) => invoke<TreeNode>('fs.tree', path),
  listFiles: (root: string) => invoke<string[]>('fs.listFiles', root),
  exists: (path: string) => invoke<boolean>('fs.exists', path),
  deletePath: (path: string) => invoke<void>('fs.delete', path),
  makeDirectory: (path: string) => invoke<void>('fs.mkdir', path),
  renamePath: (oldPath: string, newPath: string) => invoke<void>('fs.rename', oldPath, newPath),
  readImageDataUrl: (path: string) => invoke<{ dataUrl: string }>('fs.readImageDataUrl', path),
  showContextMenu: (entries: ContextMenuEntry[]) => invoke<string | null>('menu.context', entries),

  loadProject: (projectFilePath?: string) => invoke<ProjectData | null>('project.load', projectFilePath),
  resolveProject: (folderPath: string) => invoke<ProjectData | null>('project.resolve', folderPath),

  runBuild: (spec: BuildSystem, scope) => invoke('build.run', spec, scope),
  cancelBuild: () => invoke<void>('build.cancel'),

  gitStatus: (folderPath: string) => invoke<GitState>('git.status', folderPath),
  gitDiffLines: (folderPath: string, file: string) => invoke<LineDiff>('git.diffLines', folderPath, file),
  gitDiffText: (folderPath: string, file: string) => invoke<string>('git.diffText', folderPath, file),
  runTerminal: (cmd: string, cwd: string) => invoke<{ code: number | null; output: string }>('terminal.exec', cmd, cwd),
  terminalSpawn: (opts: { sessionId: string; command?: string; args?: string[]; cwd?: string; cols?: number; rows?: number }) => invoke<void>('terminal.spawn', opts),
  terminalInput: (sessionId: string, data: string) => invoke<void>('terminal.input', sessionId, data),
  terminalResize: (sessionId: string, cols: number, rows: number) => invoke<void>('terminal.resize', sessionId, cols, rows),
  terminalKill: (sessionId: string) => invoke<void>('terminal.kill', sessionId),
  homedir: () => invoke<string>('app.homedir'),
  sftpConnect: (connId: string, opts: SftpConnectOpts) => invoke<void>('sftp.connect', connId, opts),
  sftpList: (connId: string, path: string) => invoke<RemoteEntry[]>('sftp.list', connId, path),
  sftpMkdir: (connId: string, path: string) => invoke<void>('sftp.mkdir', connId, path),
  sftpUpload: (connId: string, local: string, remote: string) => invoke<void>('sftp.upload', connId, local, remote),
  sftpDownload: (connId: string, remote: string, local: string) => invoke<void>('sftp.download', connId, remote, local),
  sftpDisconnect: (connId: string) => invoke<void>('sftp.disconnect', connId),
  searchInFiles: (folders: string[], opts: SearchOptions) => invoke<SearchHit[]>('search.findInFiles', folders, opts),
  replaceInFiles: (folders: string[], opts: SearchOptions, replacement: string) => invoke<{ files: number; count: number }>('search.replaceInFiles', folders, opts, replacement),

  settingsGet: () => invoke<SettingsDict>('settings.get'),
  settingsSet: (patch: SettingsDict) => invoke<void>('settings.set', patch),
  userSettingsPath: () => invoke<string>('settings.userPath'),
  userKeymapPath: () => invoke<string>('settings.keymapPath'),
  setSpellCheckEnabled: (enabled: boolean) => invoke<void>('spellcheck.set', enabled),

  loadWorkspace: () => invoke<WorkspaceState>('workspace.load'),
  saveWorkspace: (ws: WorkspaceState) => invoke<void>('workspace.save', ws),

  aiChat: (reqId: string, messages: AiMessage[]) => invoke<void>('ai.chat', { reqId, messages }),
  aiCancel: (reqId: string) => invoke<void>('ai.cancel', reqId),
  aiComplete: (args: AiCompleteArgs) => invoke<AiCompleteResult>('ai.complete', args),
  agentChat: (reqId: string, messages: AiMessage[], autoApprove = false, pluginTools: AgentToolDef[] = []) => invoke<void>('agent.chat', { reqId, messages, autoApprove, pluginTools }),
  agentToolResult: (requestId: string, result: string) => invoke<void>('agent.toolResult', { requestId, result }),
  agentCancel: (reqId: string) => invoke<void>('agent.cancel', reqId),
  agentApprove: (approvalId: string, ok: boolean) => invoke<void>('agent.approve', { approvalId, ok }),
  agentUndo: () => invoke<string>('agent.undo'),
  hasAgentUndo: () => invoke<boolean>('agent.hasUndo'),
  memoryList: () => invoke<MemoryFact[]>('memory.list'),
  memoryAdd: (text: string) => invoke<MemoryFact>('memory.add', text),
  memoryRemove: (id: string) => invoke<void>('memory.remove', id),
  loadChatHistory: () => invoke<unknown[]>('history.load'),
  saveChatHistory: (messages: unknown[]) => invoke<void>('history.save', messages),
  listAgentTasks: () => invoke<AgentTask[]>('tasks.list'),
  updateAgentTasks: (items: { title: string; status: 'pending' | 'in_progress' | 'done' }[]) => invoke<AgentTask[]>('tasks.update', items),
  enqueueDelegation: (goal: string, autoApprove: boolean, intervalMinutes = 0) => invoke<Delegation>('delegation.enqueue', { goal, autoApprove, intervalMinutes }),
  listDelegations: () => invoke<Delegation[]>('delegation.list'),
  cancelDelegation: (id: string) => invoke<void>('delegation.cancel', id),
  clearDoneDelegations: () => invoke<number>('delegation.clearDone'),
  exportSync: (passphrase: string) => invoke<string>('sync.export', passphrase),
  importSync: (passphrase: string, blob: string) => invoke<{ memory: number; tasks: number; history: number }>('sync.import', { passphrase, blob }),
  resolveMarkdownImages: (html: string, filePath: string) =>
    invoke<MarkdownImagesResult>('markdown.images', html, filePath),
  watchProjectPaths: (paths: string[]) => invoke<void>('project.watch', paths),

  scanPackageResources: (kinds: string[]) => invoke<PackagedResource[]>('packages.scan', kinds),
  listPackages: () => invoke<PackageMeta[]>('packages.list'),
  fetchChannel: (url: string) => invoke<RemotePackage[]>('packages.fetchChannel', url),
  installPackage: (name: string, source: string) => invoke<void>('packages.install', name, source),
  removePackage: (name: string) => invoke<void>('packages.remove', name),

  checkForUpdates: () => invoke<void>('update.check'),
  quitAndInstallUpdates: () => invoke<void>('update.quitAndInstall'),

  appSetTitle: (title: string) => invoke<void>('app.setTitle', title),
  appSetDocumentEdited: (edited: boolean) => invoke<void>('app.documentEdited', edited),
  openInNewWindow: (path?: string) => invoke<void>('app.openInNewWindow', path),
  showItemInFolder: (path: string) => invoke<void>('app.showItemInFolder', path),
  revealInSidebar: (path: string) => invoke<void>('app.revealInSidebar', path),
  copyPath: (path: string) => invoke<void>('app.copyPath', path),
  copyText: (text: string) => invoke<void>('app.copyText', text),
  confirm: (message: string) => ipcRenderer.sendSync('dialog.confirm', message) as boolean,
  // 渲染层完成启动准备(工作区/文件/文件夹树都加载好)后通知主进程：显示主窗口 + 关闭启动窗
  appReady: () => ipcRenderer.send('app.ready'),

  on: (channel: string, listener: (...args: unknown[]) => void) => {
    const wrapped = (_event: unknown, ...args: unknown[]): void => listener(...args)
    ipcRenderer.on(channel, wrapped)
    return () => ipcRenderer.removeListener(channel, wrapped)
  },
  off: (channel: string) => {
    ipcRenderer.removeAllListeners(channel)
  }
}

contextBridge.exposeInMainWorld('sampleText', api)