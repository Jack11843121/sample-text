/**
 * 跨进程共享类型定义（main / preload / renderer 共同引用）。
 * 这是整个应用的契约层：任何跨 IPC 的数据结构都定义在这里。
 */

export type Platform = 'darwin' | 'win32' | 'linux'

export type Eol = 'LF' | 'CRLF' | 'CR'

export type Encoding = 'utf8' | 'utf8bom' | 'utf16le' | 'gb18030'

export type NodeKind = 'file' | 'directory' | 'symlink-file' | 'symlink-directory'

export type GitStatusChar = 'M' | 'A' | 'D' | 'R' | 'C' | 'U' | '?' | '!' | ' '

export interface TreeNode {
  name: string
  path: string
  kind: NodeKind
  /** 是否目录 */
  isDirectory: boolean
  /** 符号链接的目标（若是 symlink） */
  symlinkTarget?: string
  /** 目录的子节点（仅目录展开时加载） */
  children?: TreeNode[]
  /** 是否被 git 忽略 */
  ignored?: boolean
  /** git 状态字符（用于侧边栏徽章） */
  gitStatus?: GitStatusChar
}

export interface ReadFileResult {
  path: string
  content: string
  encoding: Encoding
  eol: Eol
  mtime: number
  /** 文件变更的外部标记（用于外部修改检测） */
  size: number
}

export interface WriteFileOptions {
  encoding?: Encoding
  eol?: Eol
}

export interface StatInfo {
  path: string
  exists: boolean
  isDirectory: boolean
  isFile: boolean
  size: number
  mtime: number
}

export interface OpenDialogResult {
  canceled: boolean
  paths: string[]
}

export interface SaveDialogResult {
  canceled: boolean
  path?: string
}

/** SFTP 连接配置 */
export interface SftpConnectOpts {
  host: string
  port?: number
  username: string
  password?: string
  privateKey?: string
  keyPath?: string
}

/** SFTP 远程目录项 */
export interface RemoteEntry {
  name: string
  isDir: boolean
  size: number
  mtime: number
}

export interface GitState {
  isRepo: boolean
  branch?: string
  /** 工作区改动文件映射：路径 -> 状态字符 */
  status: Record<string, GitStatusChar>
  /** 改动统计 */
  staged: number
  unstaged: number
  untracked: number
}

export interface LineDiff {
  added: number[]
  modified: number[]
  deleted: number[]
}

/** 工作区（会话）状态：上次打开的文件夹、文件与活动文件 */
export interface WorkspaceState {
  folders: string[]
  openFiles: string[]
  activeFile: string | null
}

/** AI 会话消息（content 可为纯文本，或多模态内容数组） */
export interface AiMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | unknown[]
}

/** Agent 流式事件（工具调用/结果/增量文本/审批申请） */
export interface AgentEvent {
  reqId: string
  type: 'tool_call' | 'tool_result' | 'delta' | 'done' | 'error' | 'approval'
  name?: string
  args?: string
  result?: string
  text?: string
  message?: string
  approvalId?: string
  tool?: string
  title?: string
  detail?: string
}

/** 内联补全 / 单次生成请求 */
export interface AiCompleteArgs {
  prompt: string
  model?: string
  temperature?: number
  maxTokens?: number
}

export interface AiCompleteResult {
  text: string
}

export interface MarkdownImagesResult {
  html: string
  resolved: number
}

/** 长期记忆条目 */
export interface MemoryFact {
  id: string
  text: string
  createdAt: number
}

/** Agent 任务清单条目 */
export interface AgentTask {
  id: string
  title: string
  status: 'pending' | 'in_progress' | 'done'
}

/** Agent 工具定义（插件可注册） */
export interface AgentToolDef {
  name: string
  description: string
  parameters: Record<string, unknown>
}

/** 委派任务（后台队列） */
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

export interface BuildResultMatch {
  file?: string
  line?: number
  column?: number
  message: string
}

export interface SearchHit {
  path: string
  line: number
  column: number
  text: string
}

export interface ContextMenuEntry {
  id: string
  label: string
  danger?: boolean
}

export interface SearchOptions {
  query: string
  caseSensitive?: boolean
  regex?: boolean
  wholeWord?: boolean
  include?: string
}

export interface BuildResult {
  exitCode: number | null
  output: string
  /** 按 file_regex 解析出的导航结果 */
  matches: BuildResultMatch[]
  /** 是否被用户取消 */
  canceled: boolean
}

/** 项目（.sublime-project）结构 */
export interface ProjectData {
  /** 绝对路径的 folders */
  folders: { path: string; name?: string; follow_symlinks?: boolean }[]
  settings?: Record<string, unknown>
  build_systems?: BuildSystem[]
  /** 项目文件自身路径（.sublime-project） */
  __projectPath?: string
}

export interface BuildSystem {
  name: string
  cmd?: string | string[]
  shell_cmd?: string
  working_dir?: string
  file_regex?: string
  line_regex?: string
  selector?: string
  variants?: BuildSystem[]
  windows?: Partial<BuildSystem>
  osx?: Partial<BuildSystem>
  linux?: Partial<BuildSystem>
  env?: Record<string, string>
  quiet?: boolean
}

export type SettingsDict = Record<string, unknown>

/** 命令：UI 层与编辑器层的统一调度单元 */
export interface CommandSpec {
  command: string
  args?: Record<string, unknown>
}

/** 键位解析结果 */
export interface KeyChord {
  key: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export interface KeyBindingRule {
  keys: string[]
  command: string
  args?: Record<string, unknown>
  context?: ContextRule[]
}

export interface ContextRule {
  key: string
  operator?:
    | 'equal'
    | 'not_equal'
    | 'regex_contains'
    | 'not_regex_contains'
    | 'regex_match'
    | 'not_regex_match'
  operand?: string | number | boolean
  match_all?: boolean
}

export interface PackagedResource {
  path: string
  type: string
  packageName: string
}

/** 远程包（channel 或 git URL）元数据 */
export interface RemotePackage {
  name: string
  description?: string
  version?: string
  source: string // git 或 zip URL
  labels?: string[]
}

/** 插件/包元数据 */
export interface PackageMeta {
  name: string
  description?: string
  version?: string
  author?: string
  homepage?: string
  /** 包根目录（loose）或 .sublime-package 路径 */
  location: string
  /** 来源类型 */
  source: 'loose' | 'sublime-package' | 'channel'
  /** 是否内建 */
  builtin?: boolean
  /** 资源合并顺序（default < 字母序 < user） */
  order: number
}

/** 平台上可用的 API 形状（preload 暴露到 window.sampleText） */
export interface SampleTextApi {
  platform: Platform
  version: string

  // 文件系统
  openDialog(): Promise<OpenDialogResult>
  openFolderDialog(): Promise<OpenDialogResult>
  saveDialog(defaultName?: string): Promise<SaveDialogResult>
  readFile(path: string): Promise<ReadFileResult>
  writeFile(path: string, content: string, opts?: WriteFileOptions): Promise<void>
  stat(path: string): Promise<StatInfo>
  readDir(path: string): Promise<TreeNode[]>
  tree(path: string): Promise<TreeNode>
  listFiles(root: string): Promise<string[]>
  exists(path: string): Promise<boolean>
  deletePath(path: string): Promise<void>
  makeDirectory(path: string): Promise<void>
  renamePath(oldPath: string, newPath: string): Promise<void>
  readImageDataUrl(path: string): Promise<{ dataUrl: string }>
  showContextMenu(entries: ContextMenuEntry[]): Promise<string | null>

  // 项目
  loadProject(projectFilePath?: string): Promise<ProjectData | null>
  resolveProject(folderPath: string): Promise<ProjectData | null>
  watchProjectPaths(paths: string[]): Promise<void>

  // 包系统
  scanPackageResources(kinds: string[]): Promise<PackagedResource[]>
  listPackages(): Promise<PackageMeta[]>
  fetchChannel(url: string): Promise<RemotePackage[]>
  installPackage(name: string, source: string): Promise<void>
  removePackage(name: string): Promise<void>

  // 自动更新
  checkForUpdates(): Promise<void>
  quitAndInstallUpdates(): Promise<void>

  // 构建
  runBuild(spec: BuildSystem, scope: { file?: string; projectPath?: string }): Promise<BuildResult>
  cancelBuild(): Promise<void>

  // git
  gitStatus(folderPath: string): Promise<GitState>
  gitDiffLines(folderPath: string, file: string): Promise<LineDiff>
  gitDiffText(folderPath: string, file: string): Promise<string>
  runTerminal(cmd: string, cwd: string): Promise<{ code: number | null; output: string }>
  terminalSpawn(opts: { sessionId: string; command?: string; args?: string[]; cwd?: string; cols?: number; rows?: number }): Promise<void>
  terminalInput(sessionId: string, data: string): Promise<void>
  terminalResize(sessionId: string, cols: number, rows: number): Promise<void>
  terminalKill(sessionId: string): Promise<void>
  homedir(): Promise<string>
  sftpConnect(connId: string, opts: SftpConnectOpts): Promise<void>
  sftpList(connId: string, path: string): Promise<RemoteEntry[]>
  sftpMkdir(connId: string, path: string): Promise<void>
  sftpUpload(connId: string, local: string, remote: string): Promise<void>
  sftpDownload(connId: string, remote: string, local: string): Promise<void>
  sftpDisconnect(connId: string): Promise<void>

  // 全局搜索
  searchInFiles(folders: string[], opts: SearchOptions): Promise<SearchHit[]>
  replaceInFiles(folders: string[], opts: SearchOptions, replacement: string): Promise<{ files: number; count: number }>

  // 设置持久化
  settingsGet(): Promise<SettingsDict>
  settingsSet(patch: SettingsDict): Promise<void>
  userSettingsPath(): Promise<string>
  userKeymapPath(): Promise<string>
  setSpellCheckEnabled(enabled: boolean): Promise<void>

  // 工作区（会话）持久化
  loadWorkspace(): Promise<WorkspaceState>
  saveWorkspace(ws: WorkspaceState): Promise<void>

  // AI
  aiChat(reqId: string, messages: AiMessage[]): Promise<void>
  agentChat(reqId: string, messages: AiMessage[], autoApprove?: boolean, pluginTools?: AgentToolDef[]): Promise<void>
  agentToolResult(requestId: string, result: string): Promise<void>
  agentCancel(reqId: string): Promise<void>
  agentApprove(approvalId: string, ok: boolean): Promise<void>
  agentUndo(): Promise<string>
  hasAgentUndo(): Promise<boolean>
  memoryList(): Promise<MemoryFact[]>
  memoryAdd(text: string): Promise<MemoryFact>
  memoryRemove(id: string): Promise<void>
  loadChatHistory(): Promise<unknown[]>
  saveChatHistory(messages: unknown[]): Promise<void>
  listAgentTasks(): Promise<AgentTask[]>
  updateAgentTasks(items: { title: string; status: 'pending' | 'in_progress' | 'done' }[]): Promise<AgentTask[]>
  enqueueDelegation(goal: string, autoApprove: boolean, intervalMinutes?: number): Promise<Delegation>
  listDelegations(): Promise<Delegation[]>
  cancelDelegation(id: string): Promise<void>
  clearDoneDelegations(): Promise<number>
  exportSync(passphrase: string): Promise<string>
  importSync(passphrase: string, blob: string): Promise<{ memory: number; tasks: number; history: number }>
  aiCancel(reqId: string): Promise<void>
  aiComplete(args: AiCompleteArgs): Promise<AiCompleteResult>
  resolveMarkdownImages(html: string, filePath: string): Promise<MarkdownImagesResult>

  // 应用
  appSetTitle(title: string): Promise<void>
  appSetDocumentEdited(edited: boolean): Promise<void>
  openInNewWindow(path?: string): Promise<void>
  showItemInFolder(path: string): Promise<void>
  revealInSidebar(path: string): Promise<void>
  copyPath(path: string): Promise<void>
  copyText(text: string): Promise<void>
  confirm(message: string): boolean
  appReady(): void

  // 事件订阅（安全封装 ipcRenderer）
  on(channel: string, listener: (...args: unknown[]) => void): () => void
  off(channel: string, listener: (...args: unknown[]) => void): void
}

/** 主进程推送给渲染层的事件通道 */
export const IPC = {
  /** 文件系统变化 */
  FS_CHANGED: 'fs:changed',
  /** 构建输出流 */
  BUILD_OUTPUT: 'build:output',
  BUILD_FINISHED: 'build:finished',
  /** git 状态更新 */
  GIT_CHANGED: 'git:changed',
  /** 外部请求打开文件（CLI / macOS open-file） */
  APP_OPEN_FILE: 'app:open-file',
  /** 设置被外部修改 */
  SETTINGS_CHANGED: 'settings:changed',
  /** 菜单命令转发 */
  MENU_COMMAND: 'menu:command',
  /** 主题系统颜色变化 */
  NATIVE_THEME_CHANGED: 'native-theme-changed',
  /** 自动更新状态 */
  UPDATE_STATE: 'update:state',
  /** AI 流式 */
  AI_STREAM: 'ai:stream',
  AI_DONE: 'ai:done',
  AI_ERROR: 'ai:error',
  AGENT_STREAM: 'agent:stream',
  AGENT_DONE: 'agent:done',
  AGENT_ERROR: 'agent:error',
  AGENT_TOOL_EXEC: 'agent:toolExec',
  /** 交互式终端输出流 */
  TERMINAL_DATA: 'terminal:data'
} as const

export type IpcResponse<T> = { ok: true; data: T } | { ok: false; error: string }