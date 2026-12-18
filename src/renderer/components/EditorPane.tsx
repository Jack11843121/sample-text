import { useEffect, useRef } from 'react'
import { store, useAppState } from '../store'
import {
  applyEditorOptions,
  createEditor,
  disposeEditor,
  getEditor,
  setGroupModel
} from '../editor/session'
import { attachVimIfEnabled } from '../features/vim'
import { isMarkdownFile } from '../features/markdown'
import { MarkdownPreview } from './MarkdownPreview'

export function EditorPane({ groupId }: { groupId: string }) {
  const state = useAppState()
  const ref = useRef<HTMLDivElement>(null)
  const group = state.groups.find((g) => g.id === groupId)
  const activePath = group?.activePath ?? null
  const isActive = state.activeGroupId === groupId
  const showPreview = isMarkdownFile(activePath) && state.ui.markdownPreview

  useEffect(() => {
    const el = ref.current
    if (!el) return
    void createEditor(groupId, el, () => store.setActiveGroup(groupId)).then((editor) => {
      if (editor) {
        void attachVimIfEnabled(editor)
        // 关键修复：Monaco 懒加载是异步的，编辑器创建完成后必须把当前活动文件的内容挂上去，
        // 否则 setGroupModel 在编辑器尚未就绪时拿到 null 就跳过、文件打开是空白
        const g = store.getState().groups.find((x) => x.id === groupId)
        if (g?.activePath) void setGroupModel(groupId, g.activePath)
      }
    })
    return () => {
      disposeEditor(groupId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId])

  useEffect(() => {
    const editor = getEditor(groupId)
    if (!editor) return
    applyEditorOptions(editor)
    void setGroupModel(groupId, activePath)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath, state.settings, state.ui.showMinimap, state.themeBase, groupId])

  useEffect(() => {
    if (isActive && !showPreview) {
      getEditor(groupId)?.focus()
    }
  }, [isActive, showPreview, groupId])

  return (
    <div className="editor-pane">
      <div ref={ref} className="editor-host" />
      {showPreview ? <MarkdownPreview themeBase={state.themeBase} /> : null}
    </div>
  )
}