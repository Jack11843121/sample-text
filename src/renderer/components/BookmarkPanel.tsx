import { useSyncExternalStore } from 'react'
import { store, useAppState } from '../store'
import { getAllBookmarks, subscribeBookmarks } from '../features/bookmarks'
import { openFile } from '../io'
import { revealLineInEditor } from '../editor/session'

let tick = 0
function useBookmarks(): number {
  return useSyncExternalStore(
    (l) => subscribeBookmarks(() => { tick += 1; l() }),
    () => tick
  )
}

export function BookmarkPanel() {
  const state = useAppState()
  useBookmarks()
  if (!state.ui.bookmarkOpen) return null
  const marks = getAllBookmarks()
  return (
    <div className="panel bookmark-panel">
      <div className="panel-header">
        <span className="panel-title">书签（{marks.length}）</span>
        <span className="panel-close no-drag" onClick={() => store.setBookmarkOpen(false)}>×</span>
      </div>
      <div className="panel-body" style={{ padding: 8 }}>
        {marks.length === 0 ? (
          <div className="find-count" style={{ padding: 16 }}>暂无书签。在编辑器里按 ⌘⌥F2 添加书签。</div>
        ) : (
          marks.map((m) => (
            <div
              key={m.path + ':' + m.line}
              className="bookmark-item"
              onClick={() => {
                void openFile(m.path).then(() => {
                  setTimeout(() => revealLineInEditor(m.line), 60)
                })
              }}
            >
              <span className="bookmark-line">{m.line}</span>
              <span className="bookmark-file">{m.path.split(/[/\\]/).pop()}</span>
              <span className="bookmark-path">{m.path}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}