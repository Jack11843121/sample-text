import Cocoa

// 原生启动器：秒开 native 窗口(约 20ms)，随后拉起 Electron 主程序，
// 等 Electron 写出「就绪信号」文件后关闭本窗口并退出。

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

// ---- 原生启动窗口 ----
let win = NSWindow(
  contentRect: NSRect(x: 0, y: 0, width: 340, height: 200),
  styleMask: [.borderless],
  backing: .buffered,
  defer: false
)
win.isOpaque = true
win.backgroundColor = NSColor(calibratedRed: 0.117, green: 0.117, blue: 0.117, alpha: 1)
win.hasShadow = true
win.level = .floating
win.center()

let logo = NSTextField(labelWithString: "📝 智能文本")
logo.font = NSFont.systemFont(ofSize: 30, weight: .bold)
logo.textColor = NSColor(calibratedWhite: 0.97, alpha: 1)
logo.alignment = .center
logo.frame = NSRect(x: 0, y: 86, width: 340, height: 40)
win.contentView?.addSubview(logo)

let spinner = NSProgressIndicator()
spinner.style = .spinning
spinner.isIndeterminate = true
spinner.frame = NSRect(x: 150, y: 46, width: 40, height: 40)
spinner.startAnimation(nil)
win.contentView?.addSubview(spinner)

win.makeKeyAndOrderFront(nil)
win.orderFrontRegardless()
NSApp.activate(ignoringOtherApps: true)

// 诊断：100ms 后把窗口可见性写入文件，便于确认是否真的渲染出来了
DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
  let vis = win.isVisible
  let s = "visible=" + String(vis) + "\n"
  try? s.write(toFile: "/tmp/splash-check.log", atomically: true, encoding: .utf8)
}

// ---- 拉起 Electron 主程序 ----
// 主二进制被重命名为 sample-text-electron；启动器本身是 sample-text
let electronPath = Bundle.main.bundlePath + "/Contents/MacOS/sample-text-electron"
let signalFile = "/tmp/sample-text-ready-" + String(getpid()) + ".ready"

let task = Process()
task.executableURL = URL(fileURLWithPath: electronPath)
let launchTs = String(Int64(Date().timeIntervalSince1970 * 1000))
task.arguments = ["--splash-signal=" + signalFile, "--launch-ts=" + launchTs]
// 不等待，让 Electron 后台运行
task.terminationHandler = { _ in }
do {
  try task.run()
} catch {
  // 拉起失败：直接退出，避免卡住
  exit(0)
}

// ---- 轮询就绪信号(由 Electron ready-to-show 时写入) ----
let deadline = Date().addingTimeInterval(10)
func check() {
  if FileManager.default.fileExists(atPath: signalFile) {
    try? FileManager.default.removeItem(atPath: signalFile)
    exit(0)
  }
  if Date() > deadline {
    exit(0) // 超时兜底
  }
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { check() }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { check() }

app.run()