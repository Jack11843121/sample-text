import { marked } from 'marked'
import DOMPurify from 'dompurify'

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

// Markdown 渲染白名单（AI 回答用）
const MD_ALLOWED_TAGS = [
  'p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'del', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'span', 'div', 'img', 'input'
]
const MD_ALLOWED_ATTR = ['href', 'title', 'class', 'colspan', 'rowspan', 'src', 'alt', 'width', 'height', 'type', 'checked', 'disabled']

/** 用 DOMPurify 白名单消毒不可信的 AI 输出（手写正则可被绕过，这里彻底拦 script/事件/javascript:） */
export function renderChatMarkdown(text: string): string {
  try {
    const raw = marked.parse(text, { async: false }) as string
    return DOMPurify.sanitize(raw, {
      ALLOWED_TAGS: MD_ALLOWED_TAGS,
      ALLOWED_ATTR: MD_ALLOWED_ATTR,
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'svg', 'math']
    })
  } catch {
    return text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)
  }
}