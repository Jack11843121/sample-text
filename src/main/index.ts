import { app, BrowserWindow, Menu, shell, session } from 'electron'
import { join } from 'path'
import { tmpdir } from 'os'
import { readFileSync, writeFileSync, mkdirSync } from 'fs'
import { registerIpc } from './ipc'
import { buildMenu } from './menu'
import { startAgent } from './services/agent'
import { SPLASH_BG } from './splashBg'
import { backgroundCheckForUpdates } from './services/updater'
import { IPC } from '../shared/types'

const HEADLESS = process.env.SAMPLE_TEXT_HEADLESS === '1'
const MAIN_T0 = Date.now()

// 启动阶段日志：真实启动时把每阶段耗时追加写入，便于定位卡在哪
function logStage(name: string): void {
  try {
    writeFileSync('/tmp/sample-text-startup.log', name + '=' + Math.round(process.uptime() * 1000) + 'ms\n', { flag: 'a' })
  } catch {
    /* 忽略 */
  }
}
logStage('process-start')

// 统一埋点上报：POST 到监控后台，失败静默忽略，绝不阻塞/报错影响主流程
function track(kind: 'usage' | 'download' | 'exposure', event: string, detail: Record<string, unknown> = {}): void {
  try {
    fetch('https://www.dashi8.com/api/track', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ product: 'textmaster', kind, event, detail })
    }).catch(() => {})
  } catch (e) {
    // 静默忽略
  }
}

// 兜底：主进程未捕获异常不再弹原生错误框，改为记录日志
process.on('uncaughtException', (err) => {
  console.error('[main:uncaughtException]', err)
})
process.on('unhandledRejection', (reason) => {
  console.error('[main:unhandledRejection]', reason)
})

// 无头自检：把 userData 切到可写临时目录（绕过沙箱对 ~/Library 的写限制）
if (HEADLESS) {
  app.setPath('userData', join(tmpdir(), 'sample-text-headless-' + Date.now()))
}

// 不再使用单实例锁：它会被僵尸/旧进程占锁导致「图标跳、窗口打不开」。
// macOS 原生 LaunchServices 会正确处理「激活已有实例 / 打开文件」。
{
  let mainWindow: BrowserWindow | null = null
  const pendingOpenPaths: string[] = []

  function focusOrOpen(paths: string[]): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      // 关键：单实例唤醒时强制重显/置顶，避免被隐藏窗口或僵尸窗口坑到「图标跳、没窗口」
      if (!mainWindow.isVisible()) mainWindow.show()
      mainWindow.show()
      mainWindow.focus()
      mainWindow.moveTop()
      if (process.platform === 'darwin') app.focus({ steal: true })
      if (paths.length > 0) {
        mainWindow.webContents.send(IPC.APP_OPEN_FILE, paths)
      }
    } else {
      pendingOpenPaths.push(...paths)
    }
  }

  app.on('second-instance', (_event, argv) => {
    focusOrOpen(parseOpenPaths(argv))
  })

  // macOS Finder 打开文件
  app.on('open-file', (event, path) => {
    event.preventDefault()
    focusOrOpen([path])
  })

  app.whenReady().then(() => {
    logStage('whenReady')
    // 应用启动埋点
    track('usage', 'launch', { version: app.getVersion() })

    // 安全基线：默认拒绝所有权限请求
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false))

    // 启动画面（单一 Electron 进程内，无原生启动器交接、无 dock 图标闪烁）
    if (!HEADLESS) {
      createSplash()
      setSplashStage('正在启动服务…', 40)
    }
    mainWindow = createMainWindow()
    if (!HEADLESS) setSplashStage('正在准备界面…', 60)
    registerIpc(mainWindow)
    Menu.setApplicationMenu(buildMenu(mainWindow))
    mainWindow.webContents.once('did-finish-load', () => {
      if (!HEADLESS) setSplashStage('正在加载编辑器…', 82)
    })

    if (HEADLESS) {
      void runHeadlessSelfCheck(mainWindow)
    } else {
      // 启动 8 秒后静默后台检查更新，有新版本在状态栏提示（不弹窗、不阻塞）
      setTimeout(() => {
        void backgroundCheckForUpdates()
      }, 8000)
    }

    const initial = [...parseOpenPaths(process.argv), ...pendingOpenPaths]
    if (initial.length > 0) {
      mainWindow.webContents.once('did-finish-load', () => {
        mainWindow?.webContents.send(IPC.APP_OPEN_FILE, initial)
      })
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow()
        registerIpc(mainWindow)
        Menu.setApplicationMenu(buildMenu(mainWindow))
      }
    })
  })

  app.on('window-all-closed', () => {
    app.quit() // 所有平台统一：关闭窗口即彻底退出，不留后台进程（避免残留占单实例锁导致打不开）
  })
}

let splashWin: BrowserWindow | null = null

function createSplash(): void {
  if (splashWin) return
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{height:100%;background:center/cover no-repeat url('${SPLASH_BG}');font-family:-apple-system,'PingFang SC','Helvetica Neue',sans-serif;display:flex;align-items:center;justify-content:center;user-select:none;-webkit-app-region:no-drag}
.wrap{display:flex;flex-direction:column;align-items:center;gap:20px}
.logo{font-size:40px;font-weight:700;color:#fff;text-shadow:0 2px 10px rgba(0,0,0,.5);letter-spacing:1px}
.stage{font-size:14px;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.6);min-height:20px}
.bar{width:300px;height:6px;background:rgba(255,255,255,.35);border-radius:3px;overflow:hidden}
.bar i{display:block;height:100%;width:0%;background:#fff;border-radius:3px;transition:width .3s ease}
.pct{font-size:13px;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.6)}
</style></head><body>
<div class="wrap">
  <div class="logo">sample-text</div>
  <div class="stage" id="stage">正在启动…</div>
  <div class="bar"><i id="bar"></i></div>
  <div class="pct" id="pct">0%</div>
</div>
</body></html>`
  splashWin = new BrowserWindow({
    width: 460,
    height: 320,
    frame: false,
    transparent: false,
    backgroundColor: '#17181c',
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: true,
    center: true,
    show: true
  })
  void splashWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  splashWin.on('closed', () => {
    splashWin = null
  })
}

function setSplashStage(stage: string, pct: number): void {
  if (!splashWin || splashWin.isDestroyed()) return
  const js = `try{document.getElementById('stage').textContent=${JSON.stringify(stage)};document.getElementById('bar').style.width='${pct}%';document.getElementById('pct').textContent='${pct}%'}catch(e){}`
  void splashWin.webContents.executeJavaScript(js).catch(() => {})
}

function destroySplash(): void {
  if (splashWin && !splashWin.isDestroyed()) splashWin.close()
  splashWin = null
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 640,
    minHeight: 420,
    title: 'sample-text',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#1e1e1e',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => {
    logStage('ready-to-show')
    if (HEADLESS) return
    // 首帧可绘制就立即显示主窗口（不再等工作区/文件夹树恢复完，避免窗口傻等 500ms+）
    // 文件/目录树由渲染层渐进加载
    setSplashStage('正在加载工作区…', 96)
    try {
      destroySplash()
      win.show()
      win.focus()
      win.moveTop()
      if (process.platform === 'darwin') app.focus({ steal: true })
      logStage('window-shown')
    } catch { /* 窗口可能已被销毁 */ }
  })
  win.webContents.once('did-finish-load', () => {
    logStage('did-finish-load')
  })

  if (HEADLESS) {
    win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      if (level >= 2) console.log('[renderer:' + level + ']', message, '@' + line, sourceId)
    })
  }

  // 阻止页面导航，保持安全边界
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:') && !url.startsWith('devtools:')) e.preventDefault()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

/** 无头自检：验证 preload/渲染层挂载与 IPC 往返（CI / 排障用） */
async function runHeadlessSelfCheck(win: BrowserWindow): Promise<void> {
  win.webContents.once('did-finish-load', async () => {
    const results: Record<string, unknown> = {}
    results['loadMs'] = Date.now() - MAIN_T0
    results['uptimeMs'] = Math.round(process.uptime() * 1000)
    await new Promise((r) => setTimeout(r, 2500))
    const ck = async (name: string, expr: string) => {
      try {
        results[name] = await win.webContents.executeJavaScript(expr, true)
      } catch (e) {
        results[name] = 'ERR:' + String((e as Error).message)
      }
    }
    // 渲染层真实耗时：bundle 执行到 React 挂载
    await ck('renderMs', `(window.__t0 && window.__tMount) ? Math.round(window.__tMount - window.__t0) : -1`)
    await ck('api', 'typeof window.sampleText')
    await ck('rootChildren', 'document.getElementById("root") ? document.getElementById("root").children.length : -1')
    await ck('settingsGet', 'window.sampleText.settingsGet().then(()=>"resolve").catch(e=>"REJECT:"+e.message)')
    await ck('listPackages', 'window.sampleText.listPackages().then(r=>"resolve:"+r.length).catch(e=>"REJECT:"+e.message)')
    await ck('readFile', 'window.sampleText.readFile("/etc/hosts").then(r=>"resolve:"+r.content.length).catch(e=>"REJECT:"+e.message)')
    await ck('stat', 'window.sampleText.stat("/etc/hosts").then(r=>"resolve:"+r.exists).catch(e=>"REJECT:"+e.message)')
    await ck('openDialog', 'Promise.race([window.sampleText.openDialog().then(r=>"resolve:"+r.canceled+":"+(r.paths||[]).length).catch(e=>"REJECT:"+e.message), new Promise(res=>setTimeout(()=>res("TIMEOUT"),4000))])')
    await ck('openFolderDialog', 'Promise.race([window.sampleText.openFolderDialog().then(r=>"resolve:"+r.canceled).catch(e=>"REJECT:"+e.message), new Promise(res=>setTimeout(()=>res("TIMEOUT"),4000))])')
    // 真实点击测试：点「新建文件」按钮（不依赖原生对话框），验证 React 点击链路
    // 启动即新建空文件 + Monaco 编辑器创建 + 标签渲染
    await ck(
      'startup',
      `(async()=>{
        await new Promise(r=>setTimeout(r,2000))
        return 'tabs='+document.querySelectorAll('.tab').length+' editors='+document.querySelectorAll('.monaco-editor').length+' lines='+document.querySelectorAll('.view-lines').length
      })()`
    )
    // 快捷键：Cmd/Ctrl+Shift+P 打开命令面板（验证 React 重渲染 + 键位）
    await ck(
      'paletteKey',
      `(async()=>{
        const meta = window.sampleText.platform==='darwin'
        window.dispatchEvent(new KeyboardEvent('keydown',{key:'P',shiftKey:true,metaKey:meta,ctrlKey:!meta,bubbles:true,cancelable:true}))
        await new Promise(r=>setTimeout(r,400))
        return 'palette='+!!document.querySelector('.palette')+' input='+!!document.querySelector('.palette-input')
      })()`
    )
    // AI 助手默认关闭：先点侧栏 🤖 打开面板，再验证
    await win.webContents.executeJavaScript(`document.querySelector('[data-entry="agent"]')?.click()`)
    await new Promise((r) => setTimeout(r, 300))
    await ck('aiChatPanel', `'open='+!!document.querySelector('.ai-chat')`)
    // AI 面板端到端：真实输入框打字 → 点发送 → agent 调工具 → 面板渲染工具卡片
    try {
      const home = join(app.getPath('home'), 'Library/Application Support/sample-text/sample-text/settings.json')
      const raw = readFileSync(home, 'utf8')
      if (JSON.parse(raw)?.ai?.apiKey) {
        const d = join(app.getPath('userData'), 'sample-text')
        mkdirSync(d, { recursive: true })
        writeFileSync(join(d, 'settings.json'), raw)
      }
    } catch { /* 无真 key 则跳过 */ }
    await ck('aiChatE2E', `(async()=>{
      const ta = document.querySelector('.ai-chat-input')
      if (!ta) return 'no-input'
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
      setter.call(ta, '用 list_dir 工具列出 /tmp 目录有哪些内容，用一句话总结')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(r=>setTimeout(r,250))
      const sendBtn = document.querySelector('.ai-chat-send')
      if (!sendBtn) return 'no-send'
      sendBtn.click()
      await new Promise(r=>setTimeout(r,25000))
      const toolCards = document.querySelectorAll('.ai-tool').length
      const msgs = document.querySelectorAll('.ai-msg').length
      const last = document.querySelectorAll('.ai-msg-text')[document.querySelectorAll('.ai-msg-text').length-1]
      return 'toolCards='+toolCards+' msgs='+msgs+' last='+(last?('('+last.textContent.slice(0,40).replace(/\\s+/g,' ')+')'):'')
    })()`)
    // 写文件 + 审批 端到端：先切「要我审批」，create_file 应弹审批 → 点允许 → 文件创建
    const approvedFile = join(tmpdir(), 'agent-e2e-approved-' + Date.now() + '.txt')
    await ck('aiWriteApproval', `(async()=>{
      // 打开面板确认、并把自动执行切到「要我审批」
      const toggle = [...document.querySelectorAll('.ai-chat-clear')].find(b => (b.textContent||'').includes('自动执行') || (b.textContent||'').includes('要我审批'))
      if (toggle && (toggle.textContent||'').includes('自动执行')) toggle.click()
      await new Promise(r=>setTimeout(r,300))
      const ta = document.querySelector('.ai-chat-input')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
      setter.call(ta, '用 create_file 工具新建文件 ${approvedFile}，内容是 hello-agent')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(r=>setTimeout(r,250))
      document.querySelector('.ai-chat-send').click()
      await new Promise(r=>setTimeout(r,16000))
      const approve = document.querySelector('.ai-tool-actions .ai-apply')
      const shown = !!approve
      if (approve && !(approve).disabled) approve.click()
      return 'approveShown='+shown
    })()`)
    await new Promise((r) => setTimeout(r, 3000))
    {
      const fsp = await import('fs/promises')
      try {
        const c = await fsp.readFile(approvedFile, 'utf8')
        results['aiWriteFile'] = 'created=true content=' + c.trim().slice(0, 20)
      } catch {
        results['aiWriteFile'] = 'created=false'
      }
    }
    // 撤销端到端：点「↩ 撤销改动」应删除刚创建的文件
    await ck('aiUndo', `(async()=>{
      const btns = [...document.querySelectorAll('.ai-chat-clear')]
      const undoBtn = btns.find(b => (b.textContent||'').includes('撤销'))
      const shown = !!undoBtn
      if (undoBtn) undoBtn.click()
      await new Promise(r=>setTimeout(r,1500))
      return 'shown='+shown
    })()`)
    await new Promise((r) => setTimeout(r, 500))
    {
      const fsp = await import('fs/promises')
      try {
        await fsp.access(approvedFile)
        results['aiUndoFile'] = 'deleted=false'
      } catch {
        results['aiUndoFile'] = 'deleted=true'
      }
    }
    // 拒绝审批：create_file → 弹审批 → 点「拒绝」→ 文件应不创建
    const rejectedFile = join(tmpdir(), 'agent-e2e-rejected-' + Date.now() + '.txt')
    await ck('aiReject', `(async()=>{
      const ta = document.querySelector('.ai-chat-input')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
      setter.call(ta, '用 create_file 工具新建文件 ${rejectedFile}，内容是 should-not-exist')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(r=>setTimeout(r,250))
      document.querySelector('.ai-chat-send').click()
      await new Promise(r=>setTimeout(r,16000))
      const reject = document.querySelector('.ai-tool-actions .ai-copy')
      const shown = !!reject
      if (reject) reject.click()
      return 'rejectShown='+shown
    })()`)
    await new Promise((r) => setTimeout(r, 2000))
    {
      const fsp = await import('fs/promises')
      try {
        await fsp.access(rejectedFile)
        results['aiRejectFile'] = 'created=true(BUG!)'
      } catch {
        results['aiRejectFile'] = 'not-created=true'
      }
    }
    // 自动执行：切 ⚡自动执行 → create_file 不弹审批直接建
    const autoFile = join(tmpdir(), 'agent-e2e-auto-' + Date.now() + '.txt')
    await ck('aiAutoApprove', `(async()=>{
      const toggle = [...document.querySelectorAll('.ai-chat-clear')].find(b => (b.textContent||'').includes('要我审批') || (b.textContent||'').includes('自动执行'))
      const hadToggle = !!toggle
      if (toggle && (toggle.textContent||'').includes('要我审批')) toggle.click()
      await new Promise(r=>setTimeout(r,300))
      const ta = document.querySelector('.ai-chat-input')
      if (!ta) return 'no-input'
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
      setter.call(ta, '用 create_file 工具新建文件 ${autoFile}，内容是 auto-approved')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(r=>setTimeout(r,250))
      document.querySelector('.ai-chat-send').click()
      await new Promise(r=>setTimeout(r,18000))
      const approve = document.querySelector('.ai-tool-actions .ai-apply')
      return 'toggle='+hadToggle+' approveCardShown='+!!approve
    })()`)
    await new Promise((r) => setTimeout(r, 1000))
    {
      const fsp = await import('fs/promises')
      try {
        const c = await fsp.readFile(autoFile, 'utf8')
        results['aiAutoFile'] = 'created=true content=' + c.trim().slice(0, 20)
      } catch {
        results['aiAutoFile'] = 'created=false'
      }
    }
    // 文件监视专项测试：真实建目录→挂载→新增文件→验证渲染层收到 FS_CHANGED
    const watchDir = join(tmpdir(), 'st-watch-' + Date.now())
    {
      const fsp = await import('fs/promises')
      await fsp.mkdir(watchDir, { recursive: true })
      await fsp.writeFile(join(watchDir, 'a.txt'), 'a')
    }
    await ck('watchSetup', `(async()=>{
      window.__fsEvents=[]
      window.sampleText.on('fs:changed',(ev)=>{window.__fsEvents.push(ev)})
      await window.sampleText.watchProjectPaths(['${watchDir}'])
      return 'done'
    })()`)
    {
      const fsp = await import('fs/promises')
      await fsp.writeFile(join(watchDir, 'b.txt'), 'b')
    }
    await new Promise((r) => setTimeout(r, 2500))
    await ck('watchEvents', `JSON.stringify((window.__fsEvents||[]).map(e=>e.event+':'+String(e.path||'').split('/').pop()))`)
    // AI IPC 冒烟：无 key 时应优雅返回「未配置」而非崩溃
    await ck('aiComplete', `window.sampleText.aiComplete({prompt:"hi"}).then(r=>"resolve:"+(r.text||"").length).catch(e=>"REJECT:"+e.message)`)
    // —— 新建文件夹/文件 → 重命名 → 删除 全链路回归（对应「右键新建文件」等） ——
    const fsDir = join(tmpdir(), 'st-fsops-' + Date.now())
    await ck('fsCreateRename', `(async()=>{
      const d = '${fsDir}'
      await window.sampleText.makeDirectory(d + '/sub')
      const dirOk = (await window.sampleText.stat(d + '/sub')).exists
      await window.sampleText.writeFile(d + '/sub/hello.txt', 'hi')
      const fileOk = await window.sampleText.exists(d + '/sub/hello.txt')
      await window.sampleText.renamePath(d + '/sub/hello.txt', d + '/sub/renamed.txt')
      const renamedOk = await window.sampleText.exists(d + '/sub/renamed.txt')
      const oldGone = !(await window.sampleText.exists(d + '/sub/hello.txt'))
      await window.sampleText.deletePath(d + '/sub')
      const delOk = !(await window.sampleText.exists(d + '/sub'))
      return 'dir='+dirOk+' file='+fileOk+' rename='+renamedOk+' oldGone='+oldGone+' del='+delOk
    })()`)
    await ck('promptConfirmCopyApi', `'confirm='+typeof window.sampleText.confirm+' copyText='+typeof window.sampleText.copyText+' promptApi='+(window.__hasTextPrompt!==undefined)`)
    await ck('agentApi', `'agentChat='+typeof window.sampleText.agentChat+' agentCancel='+typeof window.sampleText.agentCancel`)
    await ck('memoryCrud', `(async()=>{
      const f = await window.sampleText.memoryAdd('自检-测试-' + Date.now())
      const list = await window.sampleText.memoryList()
      const ok = list.some((x) => x.id === f.id)
      await window.sampleText.memoryRemove(f.id)
      const after = await window.sampleText.memoryList()
      return 'add=' + ok + ' remove=' + !after.some((x) => x.id === f.id)
    })()`)
    await ck('historyCrud', `(async()=>{
      await window.sampleText.saveChatHistory([{role:'user',content:'自检'},{role:'assistant',content:'ok'}])
      const arr = await window.sampleText.loadChatHistory()
      const ok = arr.length === 2 && arr[0].role === 'user'
      await window.sampleText.saveChatHistory([])
      return 'ok=' + ok
    })()`)
    await ck('tasksCrud', `(async()=>{
      await window.sampleText.updateAgentTasks([{title:'A',status:'pending'},{title:'B',status:'done'}])
      const list = await window.sampleText.listAgentTasks()
      const ok = list.length === 2 && list[1].status === 'done'
      await window.sampleText.updateAgentTasks([])
      return 'ok=' + ok
    })()`)
    await ck('syncCrud', `(async()=>{
      const blob = await window.sampleText.exportSync('selftest-pass')
      const res = await window.sampleText.importSync('selftest-pass', blob)
      return 'ok=' + (res && typeof res.memory === 'number' && typeof res.tasks === 'number')
    })()`)
    // Markdown 本地图片解析冒烟
    const mdImgDir = join(tmpdir(), 'st-mdimg-' + Date.now())
    {
      const fsp = await import('fs/promises')
      await fsp.mkdir(mdImgDir, { recursive: true })
      const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
      await fsp.writeFile(join(mdImgDir, 'p.png'), png1x1)
    }
    await ck('mdImages', `window.sampleText.resolveMarkdownImages('<img src="p.png">','${mdImgDir}/a.md').then(r=>'resolved='+r.resolved+' dataURI='+r.html.startsWith('<img src="data:image/png'))`)
    // 「用本应用打开文件」链路冒烟：主进程下发路径，renderer 应打开为新标签（原 1 个 → 2 个）
    const openTest = join(tmpdir(), 'st-open-' + Date.now() + '.txt')
    {
      const fsp = await import('fs/promises')
      await fsp.writeFile(openTest, 'hello open-file')
    }
    win.webContents.send(IPC.APP_OPEN_FILE, [openTest])
    await new Promise((r) => setTimeout(r, 1500))
    await ck('openViaIpc', `'tabs='+document.querySelectorAll('.tab').length+' editors='+document.querySelectorAll('.monaco-editor').length+' lines='+document.querySelectorAll('.view-line').length+' text='+(document.querySelector('.view-line')?.textContent||'')+' bg='+(document.querySelector('.monaco-editor')?getComputedStyle(document.querySelector('.monaco-editor')).backgroundColor:'none')`)
    // Markdown 预览冒烟：打开 .md → 切预览 → iframe.md-preview 渲染
    {
      const mdTest = join(tmpdir(), 'st-md-' + Date.now() + '.md')
      const fspx = await import('fs/promises')
      await fspx.writeFile(mdTest, '# 标题\n\n正文 **加粗**')
      win.webContents.send(IPC.APP_OPEN_FILE, [mdTest])
      await new Promise((r) => setTimeout(r, 1500))
      win.webContents.send(IPC.MENU_COMMAND, { command: 'markdown_toggle_preview' })
      await new Promise((r) => setTimeout(r, 900))
      await ck('mdPreview', `'preview='+!!document.querySelector('.md-preview')`)
    }
    // —— 编码/换行符回环：BOM 不能双重、CRLF 不能丢 ——
    await ck('encodingBomRoundTrip', `(async()=>{
      const p = '${join(tmpdir(), 'st-bom-' + Date.now() + '.txt')}'
      await window.sampleText.writeFile(p, '第一行\\n第二行', {encoding:'utf8bom', eol:'LF'})
      const r = await window.sampleText.readFile(p)
      await window.sampleText.writeFile(p, r.content, {encoding:r.encoding, eol:'LF'})
      const r2 = await window.sampleText.readFile(p)
      const bom = (c)=> c.charCodeAt(0)===0xfeff?'DOUBLE':'none'
      return 'enc='+r.encoding+' len='+r2.content.length+' bom1='+bom(r.content)+' bom2='+bom(r2.content)
    })()`)
    await ck('crlfRoundTrip', `(async()=>{
      const p = '${join(tmpdir(), 'st-crlf-' + Date.now() + '.txt')}'
      await window.sampleText.writeFile(p, 'a\\nb\\nc', {encoding:'utf8', eol:'CRLF'})
      const r = await window.sampleText.readFile(p)
      return 'eol='+r.eol+' crlf='+r.content.includes('\\r\\n')
    })()`)
    // —— 工作区持久化回环 ——
    await ck('workspacePersist', `(async()=>{
      await window.sampleText.saveWorkspace({folders:[], openFiles:['/tmp/a.txt'], activeFile:'/tmp/a.txt'})
      const ws = await window.sampleText.loadWorkspace()
      return 'files='+((ws.openFiles||[]).length)+' active='+(ws.activeFile||'')
    })()`)
    // —— 真实 agent 冒烟：本机若已配置 AI key，用「真实 app 代码 + 真实模型」跑一遍 ——
    try {
      const realSettingsPath = join(app.getPath('home'), 'Library/Application Support/sample-text/sample-text/settings.json')
      const realRaw = readFileSync(realSettingsPath, 'utf8')
      const realCfg = JSON.parse(realRaw) as { ai?: { apiKey?: string } }
      if (realCfg?.ai?.apiKey) {
        const targetDir = join(app.getPath('userData'), 'sample-text')
        mkdirSync(targetDir, { recursive: true })
        writeFileSync(join(targetDir, 'settings.json'), realRaw)
        await new Promise<void>((resolve) => {
          let toolCalls = 0
          startAgent(
            'selftest-real-agent',
            [{ role: 'user', content: '请用 list_dir 工具列出 /tmp 目录，然后用一句话告诉我里面大致有哪些内容' }],
            true,
            [],
            (ev) => { if (ev.type === 'tool_call') toolCalls++ },
            (text) => { results['realAgent'] = 'toolCalls=' + toolCalls + ' answer=' + String(text || '').slice(0, 70).replace(/\n/g, ' '); resolve() },
            (err) => { results['realAgent'] = 'ERR:' + String(err).slice(0, 90); resolve() }
          )
        })
      } else {
        results['realAgent'] = 'no-api-key'
      }
    } catch (e) {
      results['realAgent'] = 'skip:' + String((e as Error).message).slice(0, 80)
    }
    // 交互式终端自检：拉起 pty → 写入 echo → 捕获输出
    try {
      const { spawnPty, writePty, killPty } = await import('./services/terminal')
      results['terminal'] = await new Promise<string>((resolve) => {
        let buf = ''
        spawnPty(tmpdir(), 80, 24, (d) => { buf += d }, () => {})
        writePty('echo __PTY_OK__\r')
        setTimeout(() => {
          killPty()
          resolve(buf.includes('__PTY_OK__') ? 'spawn+echo=ok' : 'no-output:' + JSON.stringify(buf.slice(0, 80)))
        }, 2500)
      })
    } catch (e) {
      results['terminal'] = 'ERR:' + String((e as Error).message).slice(0, 90)
    }
    console.log('SELFTEST=' + JSON.stringify(results))
    app.quit()
    setTimeout(() => app.exit(0), 3000)
  })
}

/** 解析命令行中要打开的路径（过滤掉 electron 及 app 自身参数） */
function parseOpenPaths(argv: string[]): string[] {
  const out: string[] = []
  for (const arg of argv) {
    if (arg === '--new-window' || arg === '-n' || arg === '--wait' || arg === '-w') continue
    if (arg.startsWith('-')) continue
    if (/electron/i.test(arg)) continue
    if (arg.endsWith('sample-text') || arg.endsWith('sample-text')) continue
    out.push(arg)
  }
  return out
}

export { createMainWindow }