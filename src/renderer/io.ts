import { store, type DocState } from './store'
import {
  disposeModel,
  ensureModel,
  getFocusedModel,
  getFocusedPath,
  getModel,
  syncModelContent
} from './editor/session'
import { languageForPath } from './editor/languages'
import { refreshGitGutter } from './features/gitGutter'
import { emitPluginEvent } from './plugins/host'
import type { Eol } from '@shared/types'

const api = window.sampleText

/** 外部修改后重载已打开的文件（不标记脏） */
export async function reloadFile(path: string): Promise<void> {
  const r = await api.readFile(path)
  const doc = store.getState().documents.get(path)
  if (doc) {
    const next: DocState = {
      ...doc,
      value: r.content,
      encoding: r.encoding,
      eol: r.eol,
      mtime: r.mtime,
      language: languageForPath(path)
    }
    store.replaceDocument(path, next)
    void syncModelContent(path, r.content, next.language)
  }
}

export async function openFile(path: string): Promise<void> {
  const st = await api.stat(path)
  if (!st.exists) return
  if (st.isDirectory) {
    await openFolder(path)
    return
  }
  const existing = store.getState().documents.get(path)
  if (existing) {
    store.setActivePath(path)
    return
  }
  const r = await api.readFile(path)
  const doc: DocState = {
    path,
    value: r.content,
    encoding: r.encoding,
    eol: r.eol,
    mtime: r.mtime,
    dirty: false,
    untitled: false,
    language: languageForPath(path),
    openedAt: Date.now()
  }
  store.setDocument(path, doc)
  store.addRecentFile(path)
  emitPluginEvent('file.open', { path })
}

export async function openFolder(folderPath: string, opts?: { watch?: boolean }): Promise<void> {
  const project = await api.resolveProject(folderPath)
  if (project) {
    store.setProject(project)
    // 启动恢复大目录时跳过 chokidar 递归监听（29GB 会卡数分钟）；用户显式打开时仍监听
    if (opts?.watch !== false) {
      await api.watchProjectPaths(project.folders.map((f) => f.path))
      refreshGitState()
    }
  }
}

export async function refreshGitState(): Promise<void> {
  const folders = store.getState().folderPaths
  if (folders.length === 0) {
    store.setGitState(null)
    return
  }
  store.setGitState(await api.gitStatus(folders[0]))
}

export async function loadProjectFile(path: string): Promise<void> {
  const project = await api.loadProject(path)
  if (project) {
    store.setProject(project)
    await api.watchProjectPaths(project.folders.map((f) => f.path))
    refreshGitState()
  }
}

/** 持久化当前打开的会话（文件夹 + 文件列表 + 活动文件） */
export function persistWorkspace(): void {
  const state = store.getState()
  const folders = state.folderPaths
  const openFiles = state.tabOrder.filter((p) => !p.startsWith('untitled://'))
  const activeFile = state.activePath && !state.activePath.startsWith('untitled://') ? state.activePath : null
  void api.saveWorkspace({ folders, openFiles, activeFile })
}

/** 启动时恢复上次打开的会话 */
export async function restoreWorkspace(): Promise<void> {
  const ws = await api.loadWorkspace()
  // 系统保护目录（下载/桌面/文档）直接读文件会触发 macOS 每次启动弹「访问文件夹」授权，跳过。
  // 按路径「组件」精确匹配，兼容 / 与 \，避免误杀含这些字符串的普通目录（如 My Documents）
  const PROTECTED_SEG = new Set(['Downloads', 'Desktop', 'Documents'])
  const isProtected = (p: string): boolean => p.split(/[/\\]/).some((seg) => PROTECTED_SEG.has(seg))
  // 恢复打开的文件（会话记忆）：只读文件内容、加入标签页，不在启动时同步创建 Monaco 编辑器
  for (const p of ws.openFiles) {
    if (isProtected(p)) continue
    try {
      await openFile(p)
    } catch {
      // 文件已删除/不可读则跳过
    }
  }
  if (ws.activeFile && store.getState().documents.has(ws.activeFile)) {
    store.setActivePath(ws.activeFile)
  }
  // 文件夹树：惰性加载（只读顶层，点目录才展开下一层）
  const folders = (ws.folders ?? []).filter(Boolean)
  for (const f of folders) {
    await openFolder(f, { watch: false }).catch(() => {})
  }
}

export function normalizeEol(text: string, eol: Eol): string {
  if (eol === 'CRLF') return text.replace(/\r\n|\r|\n/g, '\r\n')
  if (eol === 'CR') return text.replace(/\r\n|\r|\n/g, '\r')
  return text.replace(/\r\n|\r/g, '\n')
}

async function writeContentToDisk(content: string, doc: DocState, targetPath: string): Promise<boolean> {
  const settings = store.getState().settings
  let out = content
  if (settings.trim_trailing_white_space_on_save) {
    const nl = doc.eol === 'CRLF' ? '\r\n' : doc.eol === 'CR' ? '\r' : '\n'
    out = out.split(/\r\n|\r|\n/).map((l) => l.replace(/[ \t]+$/, '')).join(nl)
  }
  const eol: Eol = doc.eol === 'CRLF' ? 'CRLF' : doc.eol === 'CR' ? 'CR' : 'LF'
  if (settings.ensure_newline_at_eof_on_save && out.length > 0 && !/[\r\n]$/.test(out)) {
    out += eol === 'CRLF' ? '\r\n' : eol === 'CR' ? '\r' : '\n'
  }
  await api.writeFile(targetPath, out, { encoding: doc.encoding, eol })
  store.markSaved(targetPath, { value: out, encoding: doc.encoding, eol, mtime: Date.now() })
  void refreshGitGutter(targetPath)
  emitPluginEvent('file.save', { path: targetPath })
  return true
}

export async function saveActive(): Promise<boolean> {
  const path = getFocusedPath()
  const model = getFocusedModel()
  if (!path || !model) return false
  const doc = store.getState().documents.get(path)
  if (!doc) return false

  if (doc.untitled) {
    return saveUntitledAs(path, doc, model.getValue())
  }
  return writeContentToDisk(model.getValue(), doc, path)
}

async function saveUntitledAs(oldPath: string, doc: DocState, content: string): Promise<boolean> {
  const base = oldPath.startsWith('untitled://') ? oldPath.slice('untitled://'.length) : 'Untitled'
  const res = await api.saveDialog(`${base}.txt`)
  if (res.canceled || !res.path) return false
  const newPath = res.path
  const newDoc: DocState = {
    ...doc,
    path: newPath,
    untitled: false,
    language: languageForPath(newPath),
    dirty: false
  }
  store.setDocument(newPath, newDoc)
  store.addRecentFile(newPath)
  // 释放旧的 untitled 模型与文档
  disposeModel(oldPath)
  const oldDocs = store.getState().documents
  if (oldDocs.has(oldPath)) {
    store.closeDocument(oldPath)
  }
  const saved = await writeContentToDisk(content, newDoc, newPath)
  if (saved) void ensureModel(newPath)
  return saved
}

export async function saveActiveAs(): Promise<boolean> {
  const path = getFocusedPath()
  const model = getFocusedModel()
  if (!path || !model) return false
  const doc = store.getState().documents.get(path)
  if (!doc) return false
  const res = await api.saveDialog(doc.untitled ? 'Untitled.txt' : (path.split(/[/\\]/).pop() ?? undefined))
  if (res.canceled || !res.path) return false
  if (doc.untitled) return saveUntitledAs(path, doc, model.getValue())
  // 非新建文件：另存为应「保存副本并切换到新文件」，而非只写一份副本、编辑器留在旧文件
  const newPath = res.path
  const newDoc: DocState = { ...doc, path: newPath, language: languageForPath(newPath), dirty: false }
  const saved = await writeContentToDisk(model.getValue(), newDoc, newPath)
  if (!saved) return false
  store.setDocument(newPath, newDoc)
  store.addRecentFile(newPath)
  void ensureModel(newPath)
  return true
}

export async function saveAll(): Promise<void> {
  const state = store.getState()
  for (const [path, doc] of state.documents) {
    if (doc.untitled) continue
    const model = getModel(path)
    if (model && doc.dirty) {
      await writeContentToDisk(model.getValue(), doc, path)
    }
  }
}

export function closeActive(): void {
  const path = getFocusedPath()
  if (!path) return
  const doc = store.getState().documents.get(path)
  if (doc?.dirty) {
    const name = path.startsWith('untitled://') ? path.slice('untitled://'.length) : path.split('/').pop()
    if (!window.sampleText.confirm(`“${name}” 有未保存的更改，关闭后更改将丢失。是否继续？`)) return
  }
  if (!path.startsWith('untitled://')) store.pushClosedFile(path)
  store.closeDocument(path)
  disposeModel(path)
}

export function closePath(path: string): void {
  const doc = store.getState().documents.get(path)
  if (doc?.dirty) {
    if (!window.sampleText.confirm(`“${path.split('/').pop()}” 有未保存的更改，是否关闭？`)) return
  }
  if (!path.startsWith('untitled://')) store.pushClosedFile(path)
  store.closeDocument(path)
  disposeModel(path)
}

/** 批量关闭（先统一确认未保存，避免逐个弹窗） */
export function closePaths(paths: string[]): void {
  const list = paths.filter(Boolean)
  if (list.length === 0) return
  const docs = store.getState().documents
  const dirty = list.filter((p) => docs.get(p)?.dirty)
  if (dirty.length > 0) {
    if (!window.sampleText.confirm(`将关闭 ${list.length} 个文件，其中 ${dirty.length} 个有未保存的更改。是否继续？`)) return
  }
  for (const p of list) {
    if (!p.startsWith('untitled://')) store.pushClosedFile(p)
    store.closeDocument(p)
    disposeModel(p)
  }
}

// ---- 状态栏辅助 ----
export function currentEolLabel(): string {
  const path = getFocusedPath()
  const doc = path ? store.getState().documents.get(path) : undefined
  if (!doc) return 'LF'
  return doc.eol === 'CRLF' ? 'CRLF' : doc.eol === 'CR' ? 'CR' : 'LF'
}

export function currentEncodingLabel(): string {
  const path = getFocusedPath()
  const doc = path ? store.getState().documents.get(path) : undefined
  if (!doc) return 'UTF-8'
  return doc.encoding === 'utf8bom' ? 'UTF-8 with BOM' : doc.encoding === 'utf16le' ? 'UTF-16 LE' : doc.encoding === 'gb18030' ? 'GB18030' : 'UTF-8'
}

export function currentIndentLabel(): string {
  const s = store.getState().settings
  return (s.translate_tabs_to_spaces === false ? 'Tab Size: ' : 'Spaces: ') + String(s.tab_size ?? 4)
}

export function currentSyntaxLabel(): string | null {
  const path = getFocusedPath()
  if (!path) return null
  return store.getState().documents.get(path)?.language ?? null
}