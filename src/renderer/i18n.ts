/**
 * 极简 i18n：中文(zh) / 英文(en) 双语。
 * 用法：t('key', {name: value}) — 占位符 {xxx} 会被替换。
 */
import { useSyncExternalStore } from 'react'

export type Lang = 'zh' | 'en'

const zh = {
  // 状态栏
  line_col: '行 {line}, 列 {col}',
  n_selections: '{n} 个选择',
  selected_lines: '选中 {n} 行',
  terminal: '终端',
  agent: '智能体',
  rec: '● REC',

  // 欢迎页
  welcome_sub: '轻量本地编辑器 + AI 个人智能体',
  new_file: '新建文件',
  open_folder: '打开文件夹',
  recent: '最近打开',

  // 工作台
  wb_terminal: '终端',
  wb_sftp: '文件(SFTP)',
  local: '本地',
  new_local_terminal: '新建本地终端',
  ssh_connect_btn: 'SSH 连接',
  terminal_close: '关闭',
  empty_prompt: '点击「＋」新建本地终端，或「🔌」连接 SSH',
  host_label: '主机',
  user_label: '用户名',
  port_label: '端口',
  key_path_label: '私钥路径(可选)',
  connect_btn: '连接',

  // SFTP
  sftp_choose_host: '选择要传输文件的主机（先在「终端 → 🔌」里保存主机）',
  sftp_no_host: '暂无保存的主机。请先在「终端 → 🔌」添加并连接一次。',
  sftp_connect_hint: '点击连接 SFTP',
  sftp_reading: '读取中…',
  sftp_empty: '空目录',
  sftp_up: '上级',
  sftp_upload: '上传文件',
  sftp_disconnect: '断开',
  sftp_open: '打开',
  sftp_uploaded: '已上传',
  sftp_downloaded: '已下载到',

  // 设置
  theme: '主题',
  theme_dark: '深色',
  theme_light: '浅色',
  language: '语言',
  lang_zh: '中文',
  lang_en: 'English',
  save: '保存',
  cancel: '取消',

  // 通用
  confirm_move: '把「{name}」移动到「{dir}」？',
  moved: '已移动到',
  notify_deleted: '已删除'
} as const

const en: Record<keyof typeof zh, string> = {
  line_col: 'Ln {line}, Col {col}',
  n_selections: '{n} selections',
  selected_lines: '{n} lines selected',
  terminal: 'Terminal',
  agent: 'Agent',
  rec: '● REC',

  welcome_sub: 'Lightweight local editor + personal AI agent',
  new_file: 'New File',
  open_folder: 'Open Folder',
  recent: 'Recent',

  wb_terminal: 'Terminal',
  wb_sftp: 'SFTP',
  local: 'local',
  new_local_terminal: 'New terminal',
  ssh_connect_btn: 'SSH',
  terminal_close: 'Close',
  empty_prompt: 'Click ＋ for a new terminal, or 🔌 to connect SSH',
  host_label: 'Host',
  user_label: 'User',
  port_label: 'Port',
  key_path_label: 'Key path (optional)',
  connect_btn: 'Connect',

  sftp_choose_host: 'Choose a host to transfer files (save one under Terminal → 🔌 first)',
  sftp_no_host: 'No saved hosts. Save one under Terminal → 🔌 first.',
  sftp_connect_hint: 'Click to connect SFTP',
  sftp_reading: 'Loading…',
  sftp_empty: 'Empty folder',
  sftp_up: 'Up',
  sftp_upload: 'Upload',
  sftp_disconnect: 'Disconnect',
  sftp_open: 'Open',
  sftp_uploaded: 'Uploaded',
  sftp_downloaded: 'Downloaded to',

  theme: 'Theme',
  theme_dark: 'Dark',
  theme_light: 'Light',
  language: 'Language',
  lang_zh: '中文',
  lang_en: 'English',
  save: 'Save',
  cancel: 'Cancel',

  confirm_move: 'Move "{name}" to "{dir}"?',
  moved: 'Moved to',
  notify_deleted: 'Deleted'
}

let current: Lang = 'zh'
const listeners = new Set<() => void>()
let tick = 0

export function setLang(l: Lang): void {
  current = l
  tick += 1
  for (const fn of listeners) fn()
}

export function getLang(): Lang {
  return current
}

export function subscribeLang(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** React hook：语言变化时触发重渲染 */
export function useLang(): Lang {
  useSyncExternalStore(
    (fn) => subscribeLang(() => fn()),
    () => tick
  )
  return current
}

/** 翻译。占位符 {xxx} 会被 args 替换。 */
export function t(key: keyof typeof zh, args?: Record<string, string | number>): string {
  const dict = current === 'en' ? en : (zh as unknown as Record<keyof typeof zh, string>)
  let s = dict[key] ?? (zh as unknown as Record<string, string>)[key] ?? String(key)
  if (args) {
    for (const [k, v] of Object.entries(args)) {
      s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(v))
    }
  }
  return s
}