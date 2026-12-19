import { store, useAppState } from '../store'

export function GitDiffPanel() {
  const state = useAppState()
  if (!state.ui.gitDiffOpen) return null
  return (
    <div className="panel git-diff-panel">
      <div className="panel-header">
        <span className="panel-title">Git 改动</span>
        <span className="panel-close no-drag" onClick={() => store.setGitDiff(false)}>
          ×
        </span>
      </div>
      <div className="panel-body" style={{ padding: 10 }}>
        <pre className="git-diff-text">{state.ui.gitDiffText}</pre>
      </div>
    </div>
  )
}