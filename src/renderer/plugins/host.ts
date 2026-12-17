import { registerCommand, registerCommandMeta, runCommand, type CommandHandler } from '../commands/registry'
import { store } from '../store'
import { IPC, type AgentToolDef } from '@shared/types'

/**
 * JS 插件宿主（信任模型与 Sublime 一致：用户安装的包即受信代码，进程内运行）。
 * 插件位于每个包的 plugin.js 文件，通过约定的全局 API 贡献命令、订阅事件。
 */

export type PluginEvent = 'file.open' | 'file.save' | 'view.activated'

export interface PluginCommandDef {
  command: string
  title: string
  category?: string
  description?: string
}

export interface PluginApi {
  name: string
  registerCommand(def: PluginCommandDef, handler: CommandHandler): void
  addCommand(def: PluginCommandDef, handler: CommandHandler): void
  registerAgentTool(def: AgentToolDef, handler: (args: Record<string, unknown>) => string | Promise<string>): void
  on(event: PluginEvent, handler: (payload: unknown) => void): void
  notify(message: string, timeoutMs?: number): void
  log(...args: unknown[]): void
  store: {
    getSetting(key: string, fallback?: unknown): unknown
    run(command: string, args?: Record<string, unknown>): boolean
  }
}

const listeners = new Map<PluginEvent, Array<(payload: unknown) => void>>()
const loadedPlugins: string[] = []

// 插件注册的 agent 工具：定义(schema) → 主进程给模型；handler → 渲染层执行
const agentToolDefs: AgentToolDef[] = []
const agentToolHandlers = new Map<string, (args: Record<string, unknown>) => string | Promise<string>>()

export function getPluginAgentTools(): AgentToolDef[] {
  return agentToolDefs
}

function dispatchAgentTool(name: string, args: Record<string, unknown>): Promise<string> {
  const h = agentToolHandlers.get(name)
  if (!h) return Promise.resolve('(插件工具不存在: ' + name + ')')
  return Promise.resolve(h(args)).then((r) => String(r)).catch((e) => '(插件工具执行失败: ' + String((e as Error).message) + ')')
}

const api = window.sampleText

function makeApi(packageName: string): PluginApi {
  function registerCmd(def: PluginCommandDef, handler: CommandHandler): void {
    registerCommand(def.command, handler)
    registerCommandMeta({ command: def.command, title: def.title, category: def.category, description: def.description })
  }
  return {
    name: packageName,
    registerCommand: registerCmd,
    addCommand: registerCmd,
    registerAgentTool(def, handler) {
      if (!def?.name || agentToolHandlers.has(def.name)) return
      agentToolDefs.push(def)
      agentToolHandlers.set(def.name, handler)
    },
    on(event, handler) {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
    },
    notify(message, timeoutMs = 3000) {
      store.notify(String(message), timeoutMs)
    },
    log(...args) {
      console.log(`[plugin:${packageName}]`, ...args)
    },
    store: {
      getSetting(key, fallback) {
        const v = store.getState().settings[key]
        return v === undefined ? fallback : v
      },
      run(command, args) {
        return runCommand(command, args)
      }
    }
  }
}

/** 执行单个插件源码 */
function executePlugin(packageName: string, source: string): void {
  try {
    // 插件以受信代码执行（Sublime 同款信任模型）；api 为唯一注入对象
    const fn = new Function('api', 'console', source)
    fn(makeApi(packageName), console)
    loadedPlugins.push(packageName)
  } catch (err) {
    console.error(`[plugins] ${packageName} 加载失败`, err)
  }
}

/** 扫描并加载 Packages 下的 plugin.js */
export async function loadPlugins(): Promise<void> {
  try {
    const resources = await api.scanPackageResources(['plugin.js'])
    for (const res of resources) {
      const r = await api.readFile(res.path)
      executePlugin(res.packageName, r.content)
    }
  } catch (err) {
    console.warn('[plugins] 扫描失败', err)
  }
}

/** 派发插件事件 */
export function emitPluginEvent(event: PluginEvent, payload: unknown): void {
  for (const h of listeners.get(event) ?? []) {
    try {
      h(payload)
    } catch (err) {
      console.error(`[plugins] 事件 ${event} 处理失败`, err)
    }
  }
}

// 主进程 agent 遇到插件工具时下发执行请求 → 渲染层调度 handler → 回传结果
api.on(IPC.AGENT_TOOL_EXEC, (p) => {
  const e = p as { requestId: string; name: string; args: Record<string, unknown> }
  void dispatchAgentTool(e.name, e.args ?? {}).then((result) => {
    void api.agentToolResult(e.requestId, result)
  })
})