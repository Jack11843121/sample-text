import type * as monaco from 'monaco-editor'
import { store } from '../store'
import { runCommand } from '../commands/registry'
import { initMonaco, editorTheme } from './monacoSetup'
import { ensureLanguages, languageForPath } from './languages'
import { lintJson } from '../features/diagnostics'
import { loadMonaco, onMonacoReady } from './monacoLoader'

// monaco 加载完成后再做语言/主题注册（延迟到第一次打开文件时）
onMonacoReady(() => {
  void initMonaco()
  void ensureLanguages()
})

const models = new Map<string, monaco.editor.ITextModel>()
const editors = new Map<string, monaco.editor.IStandaloneCodeEditor>()
let focusedEditor: monaco.editor.IStandaloneCodeEditor | null = null
// 外部同步/重载期间抑制 content listener，避免被误标 dirty
const suppressedModels = new Set<string>()

const statusListeners = new Set<() => void>()
export function onEditorStatus(listener: () => void): () => void {
  statusListeners.add(listener)
  return () => statusListeners.delete(listener)
}
function notifyStatus(): void {
  for (const l of statusListeners) l()
}

export function getFocusedEditor(): monaco.editor.IStandaloneCodeEditor | null {
  return focusedEditor
}

export function getFocusedModel(): monaco.editor.ITextModel | null {
  return focusedEditor?.getModel() ?? null
}

export function getFocusedPath(): string | null {
  const m = getFocusedModel()
  if (m) {
    for (const [path, model] of models) {
      if (model === m) return path
    }
  }
  // 兜底：没有「聚焦中」的编辑器时（如 Monaco 懒加载后编辑器未获焦），用当前活动的文件
  const ap = store.getState().activePath
  return ap && !ap.startsWith('untitled://') ? ap : null
}

export async function ensureModel(path: string): Promise<monaco.editor.ITextModel> {
  let model = models.get(path)
  if (!model) {
    const monaco = await loadMonaco()
    const doc = store.getState().documents.get(path)
    const uri = monaco.Uri.parse(path)
    model = monaco.editor.createModel(doc?.value ?? '', languageForPath(path), uri)
    model.updateOptions({ tabSize: tabSizeOf(), insertSpaces: useSpaces() })
    model.onDidChangeContent(() => {
      if (suppressedModels.has(path)) return
      const value = model!.getValue()
      store.setValue(path, value)
      recordEditPoint()
      void lintJson(model!)
    })
    void lintJson(model)
    models.set(path, model)
  }
  return model
}

export function getModel(path: string): monaco.editor.ITextModel | null {
  return models.get(path) ?? null
}

export function disposeModel(path: string): void {
  const m = models.get(path)
  if (m) {
    models.delete(path)
    m.dispose()
  }
}

/** 文件改名后重挂 model（刷新 key 与语言） */
export async function renameModel(oldPath: string, newPath: string): Promise<void> {
  const m = models.get(oldPath)
  if (!m) return
  models.delete(oldPath)
  models.set(newPath, m)
  const monaco = await loadMonaco()
  monaco.editor.setModelLanguage(m, languageForPath(newPath))
}

function tabSizeOf(): number {
  const s = store.getState().settings
  return typeof s.tab_size === 'number' ? s.tab_size : 4
}

function useSpaces(): boolean {
  return store.getState().settings.translate_tabs_to_spaces !== false
}

export function editorOptions(): monaco.editor.IStandaloneEditorConstructionOptions {
  const s = store.getState().settings
  const ui = store.getState().ui
  return {
    theme: store.getState().activeColorScheme || editorTheme(store.getState().themeBase),
    fontSize: typeof s.font_size === 'number' ? s.font_size : 13,
    fontFamily: typeof s.font_face === 'string' && s.font_face !== 'monospace' ? s.font_face : undefined,
    minimap: { enabled: ui.showMinimap && s.minimap_enabled !== false },
    lineNumbers: s.render_line_numbers === false ? 'off' : 'on',
    folding: s.fold_buttons === false ? false : true,
    showFoldingControls: s.fold_buttons === false ? 'never' : 'mouseover',
    wordWrap: s.word_wrap ? 'on' : 'off',
    automaticLayout: true,
    scrollBeyondLastLine: s.scroll_past_end !== false,
    renderWhitespace: s.draw_white_space === 'all' ? 'all' : s.draw_white_space === 'selection' ? 'selection' : 'none',
    renderLineHighlight: s.highlight_line ? 'all' : 'line',
    tabSize: tabSizeOf(),
    insertSpaces: useSpaces(),
    detectIndentation: s.detect_indentation !== false,
    autoIndent: s.auto_indent !== false ? 'full' : 'none',
    roundedSelection: false,
    cursorBlinking: 'blink',
    cursorSmoothCaretAnimation: 'on',
    renderControlCharacters: true,
    scrollbar: { useShadows: false, verticalHasArrows: false, horizontalHasArrows: false },
    glyphMargin: true,
    matchBrackets: 'always',
    guides: { bracketPairs: true, indentation: true, highlightActiveIndentation: true },
    bracketPairColorization: { enabled: true },
    stickyScroll: { enabled: true, maxLineCount: 5 },
    'semanticHighlighting.enabled': true,
    suggest: { showWords: true, shareSuggestSelections: true },
    quickSuggestions: { other: true, comments: false, strings: false },
    rulers: Array.isArray(s.ruler) ? (s.ruler as number[]) : undefined
  }
}

export function applyEditorOptions(editor: monaco.editor.IStandaloneCodeEditor): void {
  editor.updateOptions(editorOptions())
}

export async function createEditor(
  groupId: string,
  container: HTMLElement,
  onFocus: () => void
): Promise<monaco.editor.IStandaloneCodeEditor | null> {
  const existing = editors.get(groupId)
  if (existing) {
    applyEditorOptions(existing)
    return existing
  }
  const monaco = await loadMonaco()
  await initMonaco() // 关键：等主题/language 注册完成，否则 editor 会用不到 dark 主题回退亮色
  // 异步加载期间组件可能已卸载：容器脱离 DOM 就不再创建编辑器，避免泄漏
  if (!container.isConnected) return null
  const editor = monaco.editor.create(container, editorOptions())
  editor.onDidFocusEditorText(() => {
    focusedEditor = editor
    onFocus()
    notifyStatus()
  })
  editor.onDidChangeCursorSelection(() => {
    if (focusedEditor !== editor) focusedEditor = editor
    notifyStatus()
  })
  editor.onDidChangeCursorPosition(() => {
    notifyStatus()
    recordNavMove()
  })
  editor.onDidChangeModel(() => notifyStatus())
  installAiContextMenu(editor)
  editors.set(groupId, editor)
  return editor
}

/** AI 右键菜单（有选区时显示） */
function installAiContextMenu(editor: monaco.editor.IStandaloneCodeEditor): void {
  const items: [string, string, string][] = [
    ['ai.menu.rewrite', 'AI：改写所选', 'ai_rewrite'],
    ['ai.menu.translate', 'AI：翻译所选', 'ai_translate'],
    ['ai.menu.explain', 'AI：解释所选', 'ai_explain'],
    ['ai.menu.summarize', 'AI：总结所选', 'ai_summarize'],
    ['ai.menu.fix', 'AI：修复所选', 'ai_fix']
  ]
  items.forEach(([id, label, cmd], i) => {
    editor.addAction({
      id,
      label,
      contextMenuGroupId: 'ai',
      contextMenuOrder: i + 1,
      precondition: 'editorHasSelection',
      run: () => {
        runCommand(cmd)
      }
    })
  })
  editor.addAction({
    id: 'ai.menu.inline',
    label: 'AI：处理所选…',
    contextMenuGroupId: 'ai',
    contextMenuOrder: 10,
    run: () => {
      runCommand('ai_inline')
    }
  })

  // 常规编辑菜单（VS Code 风格）
  const navItems: [string, string, string][] = [
    ['ctx.rename', '重命名符号', 'rename_symbol'],
    ['ctx.gotodef', '转到定义', 'goto_definition'],
    ['ctx.references', '查找所有引用', 'goto_reference'],
    ['ctx.format', '格式化文档', 'format_document']
  ]
  navItems.forEach(([id, label, cmd], i) => {
    editor.addAction({
      id,
      label,
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 20 + i,
      run: () => {
        runCommand(cmd)
      }
    })
  })
  editor.addAction({
    id: 'ctx.quickfix',
    label: '快速修复…',
    contextMenuGroupId: 'navigation',
    contextMenuOrder: 30,
    run: () => editor.trigger('contextmenu', 'editor.action.quickFix', null)
  })
}

export function getEditor(groupId: string): monaco.editor.IStandaloneCodeEditor | null {
  return editors.get(groupId) ?? null
}

/** 返回绑定到指定模型的全部编辑器实例（分屏场景） */
export function editorsForPath(path: string): monaco.editor.IStandaloneCodeEditor[] {
  const model = models.get(path)
  if (!model) return []
  const out: monaco.editor.IStandaloneCodeEditor[] = []
  for (const e of editors.values()) {
    if (e.getModel() === model) out.push(e)
  }
  return out
}

export function forEachEditor(fn: (e: monaco.editor.IStandaloneCodeEditor) => void): void {
  for (const e of editors.values()) fn(e)
}

export function disposeEditor(groupId: string): void {
  const e = editors.get(groupId)
  if (e) {
    editors.delete(groupId)
    if (focusedEditor === e) focusedEditor = null
    e.dispose()
  }
}

export async function setGroupModel(groupId: string, path: string | null): Promise<void> {
  const editor = editors.get(groupId)
  if (!editor) return
  if (!path) {
    editor.setModel(null)
    return
  }
  const model = await ensureModel(path)
  if (editor.getModel() !== model) {
    editor.setModel(model)
  }
}

/** 外部修改文件后同步模型且不标记 dirty */
export async function syncModelContent(path: string, value: string, language?: string): Promise<void> {
  const model = models.get(path)
  if (!model) return
  if (model.getValue() !== value) {
    // 暂时挂起 content listener，避免外部同步误标 dirty
    suppressedModels.add(path)
    try {
      model.setValue(value)
    } finally {
      suppressedModels.delete(path)
    }
  }
  if (language) {
    const monaco = await loadMonaco()
    monaco.editor.setModelLanguage(model, language)
  }
}

export function revealLineInEditor(line: number): void {
  const editor = focusedEditor
  if (!editor) return
  editor.revealLineInCenter(line)
  editor.setPosition({ lineNumber: line, column: 1 })
  editor.focus()
}

// ---------------------------------------------------------------------------
// 编辑点历史（Next/Prev Edit Point）
// ---------------------------------------------------------------------------
const editPoints: { line: number; col: number }[] = []
let editPointIndex = -1

function recordEditPoint(): void {
  const e = focusedEditor
  if (!e) return
  const p = e.getPosition()
  if (!p) return
  const last = editPoints[editPoints.length - 1]
  if (last && last.line === p.lineNumber && last.col === p.column) return
  editPoints.push({ line: p.lineNumber, col: p.column })
  if (editPoints.length > 50) editPoints.shift()
  editPointIndex = editPoints.length - 1
}

export function nextEditPoint(): void {
  const e = focusedEditor
  if (!e || editPoints.length === 0) return
  editPointIndex = Math.min(editPoints.length - 1, editPointIndex + 1)
  const p = editPoints[editPointIndex]
  e.setPosition({ lineNumber: p.line, column: p.col })
  e.revealPositionInCenter({ lineNumber: p.line, column: p.col })
  e.focus()
}

export function prevEditPoint(): void {
  const e = focusedEditor
  if (!e || editPoints.length === 0) return
  editPointIndex = Math.max(0, editPointIndex - 1)
  const p = editPoints[editPointIndex]
  e.setPosition({ lineNumber: p.line, column: p.col })
  e.revealPositionInCenter({ lineNumber: p.line, column: p.col })
  e.focus()
}

// ---------------------------------------------------------------------------
// 导航历史（Ctrl+- / Ctrl+Shift+- 前后穿梭）
// ---------------------------------------------------------------------------
interface NavLoc {
  path: string
  line: number
  col: number
}
const backStack: NavLoc[] = []
const fwdStack: NavLoc[] = []
let lastNav: NavLoc | null = null
let suppressNav = false

function curNavLoc(): NavLoc | null {
  const e = focusedEditor
  const p = e?.getPosition()
  const path = store.getState().activePath
  if (!e || !p || !path) return null
  return { path, line: p.lineNumber, col: p.column }
}

function recordNavMove(): void {
  if (suppressNav) return
  const c = curNavLoc()
  if (!c) {
    lastNav = null
    return
  }
  if (lastNav && (lastNav.path !== c.path || Math.abs(lastNav.line - c.line) > 5 || Math.abs(lastNav.col - c.col) > 60)) {
    backStack.push(lastNav)
    if (backStack.length > 200) backStack.shift()
    fwdStack.length = 0
  }
  lastNav = c
}

function goNavLoc(loc: NavLoc): void {
  suppressNav = true
  store.setActivePath(loc.path)
  setTimeout(() => {
    const e = focusedEditor
    if (e && store.getState().activePath === loc.path) {
      e.setPosition({ lineNumber: loc.line, column: loc.col })
      e.revealPositionInCenter({ lineNumber: loc.line, column: loc.col })
      e.focus()
    }
    suppressNav = false
  }, 40)
}

export function navigateBack(): void {
  if (backStack.length === 0) return
  const cur = curNavLoc()
  if (cur && curNavLoc()?.path === backStack[backStack.length - 1].path) return
  if (cur) fwdStack.push(cur)
  goNavLoc(backStack.pop() as NavLoc)
}

export function navigateForward(): void {
  if (fwdStack.length === 0) return
  const cur = curNavLoc()
  if (cur) backStack.push(cur)
  goNavLoc(fwdStack.pop() as NavLoc)
}

/** 更新编辑器的语言（打开/设置变化时） */
export async function refreshModelLanguage(path: string): Promise<void> {
  const model = models.get(path)
  if (model) {
    const monaco = await loadMonaco()
    monaco.editor.setModelLanguage(model, languageForPath(path))
  }
}

export function disposeAll(): void {
  for (const [, model] of models) model.dispose()
  models.clear()
  for (const [, editor] of editors) editor.dispose()
  editors.clear()
  focusedEditor = null
}