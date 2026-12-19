import { promises as fs } from 'fs'
import { listFiles } from './filesystem'
import { writeFileAtomic } from './atomicWrite'
import type { SearchHit, SearchOptions } from '@shared/types'

function buildPattern(opts: SearchOptions): RegExp | null {
  if (opts.regex) {
    try {
      return new RegExp(opts.query, 'g' + (opts.caseSensitive ? '' : 'i'))
    } catch {
      return null
    }
  }
  const escaped = opts.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const q = opts.wholeWord ? `\\b${escaped}\\b` : escaped
  return new RegExp(q, 'g' + (opts.caseSensitive ? '' : 'i'))
}

export async function findInFiles(folders: string[], opts: SearchOptions): Promise<SearchHit[]> {
  const hits: SearchHit[] = []
  const pattern = buildPattern(opts)
  if (!pattern) return hits

  for (const folder of folders) {
    const files = await listFiles(folder)
    for (const file of files) {
      if (opts.include && !file.endsWith(opts.include)) continue
      // 跳过超大文件与二进制文件，避免把图片/压缩包/大日志读进内存卡顿
      try {
        const st = await fs.stat(file)
        if (st.size > 2 * 1024 * 1024) continue
      } catch {
        continue
      }
      let content: string
      try {
        content = await fs.readFile(file, 'utf8')
      } catch {
        continue
      }
      if (content.includes('\u0000')) continue // 二进制文件（含空字节）
      const lines = content.split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        let m: RegExpExecArray | null
        pattern.lastIndex = 0
        while ((m = pattern.exec(line)) !== null) {
          hits.push({
            path: file,
            line: i + 1,
            column: (m.index ?? 0) + 1,
            text: line.trim()
          })
          if (m[0].length === 0) pattern.lastIndex++
          if (hits.length > 5000) return hits
        }
      }
    }
  }
  return hits
}

/** 全项目替换：返回 { files(改动文件数), count(替换次数) } */
export async function replaceInFiles(folders: string[], opts: SearchOptions, replacement: string): Promise<{ files: number; count: number }> {
  const pattern = buildPattern(opts)
  if (!pattern) return { files: 0, count: 0 }
  let fileCount = 0
  let total = 0
  for (const folder of folders) {
    const files = await listFiles(folder)
    for (const file of files) {
      if (opts.include && !file.endsWith(opts.include)) continue
      try {
        const st = await fs.stat(file)
        if (st.size > 2 * 1024 * 1024) continue
      } catch {
        continue
      }
      let content: string
      try {
        content = await fs.readFile(file, 'utf8')
      } catch {
        continue
      }
      if (content.includes('\u0000')) continue
      const matches = content.match(pattern)
      if (!matches || matches.length === 0) continue
      pattern.lastIndex = 0
      const replaced = content.replace(pattern, replacement)
      if (replaced === content) continue
      await writeFileAtomic(file, replaced)
      fileCount++
      total += matches.length
    }
  }
  return { files: fileCount, count: total }
}