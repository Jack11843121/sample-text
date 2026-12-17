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

/** 简单消毒：去掉 script/style/iframe 与事件属性、javascript: 协议，供渲染不可信的 AI 输出 */
function sanitizeHtml(html: string): string {
  return html
    .replace(/<\s*(script|style|iframe)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')?\s*javascript:[^"'>\s]*(\2)?/gi, '$1="#"')
}

/** 渲染 AI 回答为安全 HTML（Markdown/代码块/列表） */
export function renderChatMarkdown(text: string): string {
  try {
    return sanitizeHtml(marked.parse(text, { async: false }) as string)
  } catch {
    return text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)
  }
}