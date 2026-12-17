// Monaco 懒加载：monaco-editor 约 5MB，启动时不加载，第一次打开/新建文件时才动态 import。
type Monaco = typeof import('monaco-editor')

let p: Promise<Monaco> | null = null
let readyQ: Array<(m: Monaco) => void> = []

export function loadMonaco(): Promise<Monaco> {
  if (!p) {
    p = import('monaco-editor')
    const q = readyQ
    readyQ = []
    void p.then((m) => {
      for (const f of q) {
        try {
          f(m)
        } catch (e) {
          console.error('[monaco] ready 回调失败', e)
        }
      }
    })
  }
  return p
}

/** 在 monaco 加载完成后执行（若已开始加载则挂到 then；未加载则排队）。用于延迟注册语言/主题/补全等 */
export function onMonacoReady(fn: (m: Monaco) => void): void {
  if (p) {
    void p.then(fn)
  } else {
    readyQ.push(fn)
  }
}

export function isMonacoLoaded(): boolean {
  return p !== null
}