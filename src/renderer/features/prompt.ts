// 替代 Electron 里失效的 window.prompt：基于 React 的文本输入弹窗
export interface PromptState {
  open: boolean
  title: string
  value: string
  masked: boolean
}

let state: PromptState = { open: false, title: '', value: '', masked: false }
let resolver: ((v: string | null) => void) | null = null
const listeners = new Set<() => void>()

function notify(): void {
  for (const l of listeners) l()
}

export function subscribePrompt(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function getPromptState(): PromptState {
  return state
}

export function promptText(title: string, initial = ''): Promise<string | null> {
  return new Promise((resolve) => {
    resolver = resolve
    state = { open: true, title, value: initial, masked: false }
    notify()
  })
}

/** 密码输入框（输入内容遮罩显示） */
export function promptPassword(title: string, initial = ''): Promise<string | null> {
  return new Promise((resolve) => {
    resolver = resolve
    state = { open: true, title, value: initial, masked: true }
    notify()
  })
}

export function setPromptValue(v: string): void {
  state = { ...state, value: v }
  notify()
}

export function submitPrompt(): void {
  const v = state.value
  const r = resolver
  resolver = null
  state = { open: false, title: '', value: '', masked: false }
  notify()
  r?.(v)
}

export function cancelPrompt(): void {
  const r = resolver
  resolver = null
  state = { open: false, title: '', value: '', masked: false }
  notify()
  r?.(null)
}