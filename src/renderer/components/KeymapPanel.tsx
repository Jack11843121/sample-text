import { store, useAppState } from '../store'
import { getCommandMetas } from '../commands/registry'
import { DEFAULT_KEYBINDINGS } from '../keybindings/defaults'

function fmtKeys(keys: string[]): string {
  const sym: Record<string, string> = {
    primary: '⌘/Ctrl', super: '⌘', command: '⌘', cmd: '⌘', meta: '⌘', windows: 'Win', win: 'Win',
    ctrl: 'Ctrl', control: 'Ctrl', alt: '⌥', option: '⌥', shift: '⇧'
  }
  return keys
    .map((k) =>
      k
        .split('+')
        .map((t) => {
          const low = t.toLowerCase()
          if (sym[low]) return sym[low]
          if (/^f\d{1,2}$/i.test(t)) return t.toUpperCase()
          return t.length === 1 ? t.toUpperCase() : t
        })
        .join('')
    )
    .join('　')
}

export function KeymapPanel() {
  const state = useAppState()
  if (!state.ui.keymapOpen) return null
  const metas = new Map(getCommandMetas().map((m) => [m.command, m]))
  const grouped = new Map<string, { keys: string; title: string }[]>()
  const seen = new Set<string>()
  for (const r of DEFAULT_KEYBINDINGS) {
    const m = metas.get(r.command)
    if (!m) continue
    const keys = fmtKeys(r.keys)
    const dedupe = keys + '|' + m.title
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    const cat = m.category ?? '其它'
    const arr = grouped.get(cat) ?? []
    arr.push({ keys, title: m.title })
    grouped.set(cat, arr)
  }
  return (
    <div className="panel keymap-panel">
      <div className="panel-header">
        <span className="panel-title">快捷键</span>
        <span className="panel-close no-drag" onClick={() => store.setKeymapOpen(false)}>
          ×
        </span>
      </div>
      <div className="panel-body" style={{ padding: 12 }}>
        {[...grouped.entries()].map(([cat, rows]) => (
          <div key={cat} style={{ marginBottom: 14 }}>
            <div className="keymap-cat">{cat}</div>
            {rows.map((r) => (
              <div key={r.keys + r.title} className="keymap-row">
                <span className="keymap-keys">{r.keys}</span>
                <span className="keymap-title">{r.title}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}