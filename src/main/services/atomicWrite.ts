import { promises as fs } from 'fs'

/** 原子写：先写临时文件 → fsync → rename 覆盖，避免崩溃/断电在磁盘留半截文件 */
export async function writeFileAtomic(path: string, data: string | Buffer): Promise<void> {
  const tmp = path + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2)
  try {
    await fs.writeFile(tmp, data)
    const fh = await fs.open(tmp, 'r')
    try {
      await fh.sync()
    } finally {
      await fh.close()
    }
    await fs.rename(tmp, path)
  } catch (e) {
    try {
      await fs.unlink(tmp)
    } catch {
      /* 清理临时文件失败可忽略 */
    }
    throw e
  }
}