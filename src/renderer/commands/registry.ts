export type CommandHandler = (args?: Record<string, unknown>) => void | boolean

import { getLang } from '../i18n'

const registry = new Map<string, CommandHandler>()

export function registerCommand(name: string, handler: CommandHandler): void {
  registry.set(name, handler)
}

export function getCommand(name: string): CommandHandler | undefined {
  return registry.get(name)
}

export function runCommand(name: string, args?: Record<string, unknown>): boolean {
  const handler = registry.get(name)
  if (!handler) {
    console.warn(`[commands] 未注册的命令: ${name}`)
    return false
  }
  try {
    const result = handler(args)
    if (recordSink && !MACRO_CTL.has(name)) recordSink({ command: name, args })
    return result !== false
  } catch (err) {
    console.error(`[commands] 执行失败: ${name}`, err)
    return false
  }
}

export function commandNames(): string[] {
  return [...registry.keys()]
}

// ---- 宏录制钩子 ----
export interface MacroEntry {
  command: string
  args?: Record<string, unknown>
}

const MACRO_CTL = new Set(['record_macro', 'run_macro', 'save_macro', 'redo_or_repeat'])

let recordSink: ((e: MacroEntry) => void) | null = null
export function setMacroRecordSink(sink: ((e: MacroEntry) => void) | null): void {
  recordSink = sink
}

/** 命令元数据（用于 Command Palette 显示分组与描述） */
export interface CommandMeta {
  command: string
  title: string
  category?: string
  description?: string
}

const commandMeta: CommandMeta[] = []

// 中文命令标题 → 英文（i18n 增量：这些是后加的 zh 标题，其余命令本就是英文）
const TITLE_EN: Record<string, string> = {
  '切换工作台': 'Toggle Workspace',
  '切换深色/浅色主题': 'Toggle Dark/Light Theme',
  '工作台：终端/SFTP/笔记': 'Workspace: Terminal / SFTP',
  '快捷键帮助': 'Keyboard Shortcuts',
  '查看 Git 改动': 'View Git Diff',
  '查看书签': 'View Bookmarks',
  '跳转到定义（跨文件）': 'Go to Definition (Cross-file)',
  'AI 助手（聊天）': 'AI Assistant (Chat)',
  'Agent 工具箱（记忆/任务/委派/同步）': 'Agent Toolbox (Memory / Tasks / Delegation / Sync)',
  'Markdown 预览 / 源码切换': 'Toggle Markdown Preview',
  'AI 处理选中文本…': 'AI: Transform Selection…',
  'AI：': 'AI: ',
  '显示/隐藏大纲 (Outline)': 'Toggle Outline',
  '重命名符号 (Rename Symbol)': 'Rename Symbol'
}

export function registerCommandMeta(meta: CommandMeta): void {
  commandMeta.push(meta)
}

export function getCommandMetas(): CommandMeta[] {
  if (getLang() === 'en') {
    return commandMeta.map((m) => (TITLE_EN[m.title] ? { ...m, title: TITLE_EN[m.title] } : m))
  }
  return commandMeta
}