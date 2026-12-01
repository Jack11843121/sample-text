import { marked } from 'marked'

marked.setOptions({ gfm: true, breaks: false })

export function isMarkdownFile(path: string | null | undefined): boolean {
  if (!path) return false
  const lower = path.toLowerCase()
  return lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.mdown')
}

export function renderMarkdown(text: string): string {
  try {
    return marked.parse(text, { async: false }) as string
  } catch {
    return ''
  }
}