import { useEffect, useRef, useState } from 'react'
import { t, useLang, setLang } from './i18n'
import { store, useAppState } from './store'
import { EditorPane } from './components/EditorPane'
import { TabBar } from './components/TabBar'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { CommandPalette } from './components/CommandPalette'
import { BuildPanel } from './components/BuildPanel'
import { FindInFiles } from './components/FindInFiles'
import { GitDiffPanel } from './components/GitDiffPanel'
import { KeymapPanel } from './components/KeymapPanel'
import { BookmarkPanel } from './components/BookmarkPanel'
import { Workbench } from './components/Workbench'
import { AiInlineModal } from './components/AiInlineModal'
import { AiChatPanel } from './components/AiChatPanel'
import { Breadcrumb, OutlinePanel } from './components/SourceStructure'
import { SettingsPanel } from './components/SettingsPanel'
import { TextPromptModal } from './components/TextPromptModal'
import './features/ai'
import { restoreChatHistory } from './features/ai'
import './features/rename'
import { initDiagnostics } from './features/diagnostics'
import { openFile, reloadFile, refreshGitState, restoreWorkspace, persistWorkspace, saveAll } from './io'
import { refreshGitGutter } from './features/gitGutter'
import { refreshBookmarks } from './features/bookmarks'
import { emitPluginEvent } from './plugins/host'
import { loadMonaco } from './editor/monacoLoader'
import { applyEditorOptions, forEachEditor } from './editor/session'
import { runCommand } from './commands/registry'
import { setKeybindings } from './keybindings/loader'
import { DEFAULT_KEYBINDINGS } from './keybindings/defaults'
import { IPC } from '@shared/types'

const api = window.sampleText

// 关键：必须在 React 挂载前注册「用本应用打开文件」监听——macOS/Windows 通过
// 「打开方式」或拖入图标启动时，主进程在 did-finish-load 就会下发路径；若等到
// useEffect 才注册监听，首帧的路径消息会被丢掉，表现为文件打不开。
// 启动阶段收到的路径先入队，等「恢复工作区」完成后再打开，确保它是最终激活的 tab（不被旧文件覆盖）
const pendingOpenQueue: string[] = []
let appInitialized = false
api.on(IPC.APP_OPEN_FILE, (paths) => {
  const list = (Array.isArray(paths) ? paths : [paths]) as string[]
  if (appInitialized) {
    for (const p of list) void openFile(p)
  } else {
    pendingOpenQueue.push(...list)
  }
})

function Welcome() {
  // 启动时只出这个轻量欢迎页（不创建 Monaco 编辑器），点按钮/开文件才真正建编辑器 → 启动飞快
  const state = useAppState()
  useLang()
  const recents = state.ui.recentFiles.filter((p) => !p.startsWith('untitled://')).slice(0, 10)
  return (
    <div className="welcome">
      <div className="welcome-box">
        <div className="welcome-logo">📝 sample-text</div>
        <div className="welcome-sub">{t('welcome_sub')}</div>
        <div className="welcome-actions">
          <button className="btn-primary" onClick={() => store.newUntitled()}>＋ {t('new_file')}</button>
          <button className="btn-ghost" onClick={() => runCommand('open_folder_dialog')}>📂 {t('open_folder')}</button>
          <button className="btn-ghost" onClick={() => store.toggleAiChat()}>🤖 {t('agent')}</button>
        </div>
        {recents.length > 0 ? (
          <div className="welcome-recents">
            <div className="welcome-recents-title">{t('recent')}</div>
            {recents.map((p) => (
              <button key={p} className="welcome-recent" onClick={() => void openFile(p)} title={p}>
                <span className="welcome-recent-name">{p.split(/[/\\]/).pop()}</span>
                <span className="welcome-recent-path">{p}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default function App() {
  const state = useAppState()
  const [dragOver, setDragOver] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // 初始化：键位 + 设置 + 主题 + 恢复上次会话（无则新建空文件，Sublime 行为）
  useEffect(() => {
    ;(window as unknown as { __tMount: number }).__tMount = performance.now()
    setKeybindings(DEFAULT_KEYBINDINGS)
    document.documentElement.dataset.platform = window.sampleText.platform
    void api.settingsGet().then((user) => {
      store.setUserSettings(user)
      setLang(user?.lang === 'en' ? 'en' : 'zh')
    })

    // 默认强制深色（Sublime 深色系），不跟随系统浅色
    store.setThemeBase('dark')
    initDiagnostics()

    // 所有启动准备(工作区/文件/文件夹树/会话)完成后，打开「打开方式」传入的文件，再通知主进程显示主窗口
    void (async () => {
      try {
        await restoreWorkspace()
        await restoreChatHistory()
      } catch (e) {
        console.warn('[startup] 恢复会话失败', e)
      } finally {
        appInitialized = true
        for (const p of pendingOpenQueue.splice(0)) {
          await openFile(p)
        }
        requestAnimationFrame(() => window.sampleText.appReady())
      }
    })()
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = state.themeBase
    const scheme = state.activeColorScheme || 'sample-text-dark'
    void loadMonaco().then((m) => m.editor.setTheme(scheme))
    forEachEditor((e) => applyEditorOptions(e))
  }, [state.themeBase, state.activeColorScheme])

  // 自动保存：窗口失焦时保存
  useEffect(() => {
    if (state.settings.auto_save !== 'onFocusChange') return
    const onBlur = (): void => {
      void saveAll()
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [state.settings.auto_save])

  // 自动保存：延迟（停止编辑后 N 毫秒保存）
  useEffect(() => {
    if (state.settings.auto_save !== 'afterDelay') return
    const hasDirty = [...state.documents.values()].some((d) => d.dirty)
    if (!hasDirty) return
    const t = setTimeout(() => {
      void saveAll()
    }, (state.settings.auto_save_delay as number) ?? 1000)
    return () => clearTimeout(t)
  }, [state.settings.auto_save, state.settings.auto_save_delay, state.documents])

  useEffect(() => {
    void refreshGitGutter(state.activePath)
    refreshBookmarks(state.activePath)
    if (state.activePath) emitPluginEvent('view.activated', { path: state.activePath })
  }, [state.activePath])

  // 会话持久化：文件夹 / 打开文件集合 / 活动文件变化时（防抖 600ms）保存
  useEffect(() => {
    const t = setTimeout(() => persistWorkspace(), 600)
    return () => clearTimeout(t)
  }, [state.folderPaths, state.tabOrder, state.activePath])

  // IPC 事件
  useEffect(() => {
    const offMenu = api.on(IPC.MENU_COMMAND, (payload) => {
      const p = payload as { command: string; args?: Record<string, unknown> }
      runCommand(p.command, p.args)
    })
    const offFs = api.on(IPC.FS_CHANGED, (ev) => {
      const e = ev as { event: string; path: string }
      const docs = store.getState().documents
      const doc = docs.get(e.path)
      if (e.event === 'change' && doc) {
        if (!doc.dirty) {
          void reloadFile(e.path)
        } else if (window.sampleText.confirm(`「${e.path.split('/').pop()}」已在外部被修改，但本地有未保存的更改。\n确定 = 放弃本地更改，加载外部版本；取消 = 保留本地更改（保存时将覆盖外部）。`)) {
          void reloadFile(e.path)
        }
      }
      if (e.event === 'add' || e.event === 'addDir' || e.event === 'unlink' || e.event === 'unlinkDir') {
        void refreshGitState()
        store.bumpTreeVersion()
      }
    })
    return () => {
      offMenu()
      offFs()
    }
  }, [])

  const groups = state.groups
  const layoutClass = 'layout-' + state.layout
  const empty = state.tabOrder.length === 0

  function handleDrop(e: React.DragEvent): void {
    e.preventDefault()
    setDragOver(false)
    const files = e.dataTransfer.files
    for (let i = 0; i < files.length; i++) {
      const f = files[i] as File & { path?: string }
      if (f.path) void openFile(f.path)
    }
  }

  return (
    <div
      className="app-root"
      ref={rootRef}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {dragOver ? <div className="drop-overlay">松开以打开文件 / 文件夹</div> : null}
      <div className="app-body">
        <Sidebar />
        <div className="main-col">
          <TabBar />
          <Breadcrumb />
          <div className={'editor-area ' + layoutClass}>
            {empty ? (
              <Welcome />
            ) : (
              groups.map((g) => (
                <div
                  key={g.id}
                  className={'pane-wrap' + (g.id === state.activeGroupId ? ' active' : '')}
                  onMouseDownCapture={() => store.setActiveGroup(g.id)}
                >
                  <EditorPane groupId={g.id} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      <BuildPanel />
      <FindInFiles />
      <GitDiffPanel />
      <KeymapPanel />
      <BookmarkPanel />
      <Workbench />
      <StatusBar />
      <CommandPalette />
      <AiInlineModal />
      <AiChatPanel />
      <OutlinePanel />
      <SettingsPanel />
      <TextPromptModal />
    </div>
  )
}