import { readFile } from 'fs/promises'
import { dirname, extname, resolve } from 'path'

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp',
  ico: 'image/x-icon', avif: 'image/avif', apng: 'image/apng'
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024

export interface MarkdownImagesResult {
  html: string
  resolved: number
}

/**
 * 把 markdown 渲染后 HTML 里「本地相对图片」的 src 替换成 base64 data URI，
 * 让阅读模式能显示本地图片。网络图(data/http/file/绝对路径)原样保留。
 */
export async function resolveMarkdownImages(html: string, mdFilePath: string): Promise<MarkdownImagesResult> {
  const baseDir = dirname(mdFilePath)
  const imgRe = /(<img\b[^>]*\bsrc=")([^"]+)("[^>]*>)/gi
  const matches = Array.from(html.matchAll(imgRe))
  if (matches.length === 0) return { html, resolved: 0 }

  const work = matches.map(async (m) => {
    const full = m[0]
    const pre = m[1]
    const src = m[2]
    const post = m[3]
    if (/^(https?:|data:|file:|blob:|\/|\\)/i.test(src)) return null
    if (src.trim() === '' || src.startsWith('#')) return null
    try {
      const abs = resolve(baseDir, decodeURIComponent(src))
      const buf = await readFile(abs)
      if (buf.length > MAX_IMAGE_BYTES) return null
      const mime = MIME[extname(abs).slice(1).toLowerCase()]
      if (!mime) return null
      return { full, replace: pre + 'data:' + mime + ';base64,' + buf.toString('base64') + post }
    } catch {
      return null
    }
  })

  const resolved = (await Promise.all(work)).filter((r): r is { full: string; replace: string } => r !== null)
  let out = html
  for (const r of resolved) out = out.replace(r.full, r.replace)
  return { html: out, resolved: resolved.length }
}