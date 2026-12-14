import { useEffect, useMemo, useState } from 'react'
import { useAppState } from '../store'
import { renderMarkdown } from '../features/markdown'

export function MarkdownPreview({ themeBase }: { themeBase: string }) {
  const state = useAppState()
  const path = state.activePath
  const doc = path ? state.documents.get(path) : undefined
  const text = doc?.value ?? ''

  const [html, setHtml] = useState('')
  useEffect(() => {
    let alive = true
    const base = renderMarkdown(text)
    if (!path) {
      setHtml(base)
      return () => {
        alive = false
      }
    }
    window.sampleText
      .resolveMarkdownImages(base, path)
      .then((r) => {
        if (alive) setHtml(r.html)
      })
      .catch(() => {
        if (alive) setHtml(base)
      })
    return () => {
      alive = false
    }
  }, [text, path])

  const dark = themeBase !== 'light'
  const bg = dark ? '#1e1e1e' : '#ffffff'
  const fg = dark ? '#d4d4d4' : '#333333'
  const dim = dark ? '#9a9a9a' : '#666666'
  const accent = dark ? '#6ea8fe' : '#2b6fd6'
  const border = dark ? '#3c3c3c' : '#e0e0e0'
  const codeBg = dark ? '#2a2a2a' : '#f3f3f3'

  const srcDoc = useMemo(
    () => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;padding:0}
      body{font:15px/1.7 -apple-system,'Segoe UI',Roboto,sans-serif;color:${fg};background:${bg};padding:28px 36px;max-width:880px;margin:0 auto;word-wrap:break-word}
      h1,h2,h3,h4,h5,h6{line-height:1.3;margin:1.2em 0 .5em;font-weight:600}
      h1{font-size:1.9em;border-bottom:1px solid ${border};padding-bottom:.3em}
      h2{font-size:1.5em;border-bottom:1px solid ${border};padding-bottom:.3em}
      h3{font-size:1.25em}
      code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.88em;background:${codeBg};padding:2px 6px;border-radius:4px}
      pre{background:${codeBg};padding:14px 16px;border-radius:8px;overflow:auto;line-height:1.55}
      pre code{background:none;padding:0}
      a{color:${accent}}
      img{max-width:100%}
      table{border-collapse:collapse;margin:1em 0}
      th,td{border:1px solid ${border};padding:6px 12px}
      th{background:${codeBg}}
      blockquote{border-left:4px solid ${border};margin:1em 0;padding:2px 16px;color:${dim}}
      hr{border:none;border-top:1px solid ${border};margin:1.5em 0}
      ul,ol{padding-left:1.6em}
      li{margin:.25em 0}
      input[type=checkbox]{margin-right:.4em}
    </style></head><body>${html}</body></html>`,
    [html, dark, fg, dim, accent, border, codeBg]
  )

  return <iframe className="md-preview" sandbox="" srcDoc={srcDoc} title="Markdown 预览" />
}