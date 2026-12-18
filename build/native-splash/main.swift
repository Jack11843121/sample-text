import Cocoa

// 原生启动器：点击即秒开 native 窗口(约 20ms)，随后拉起 Electron 主程序，
// 等 Electron 写出「就绪信号」文件后关闭本窗口并退出。

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

// ---- 原生启动窗口(放大版) ----
let W: CGFloat = 480
let H: CGFloat = 300
let win = NSWindow(
  contentRect: NSRect(x: 0, y: 0, width: W, height: H),
  styleMask: [.borderless],
  backing: .buffered,
  defer: false
)
win.isOpaque = true
win.backgroundColor = NSColor(calibratedRed: 0.09, green: 0.094, blue: 0.11, alpha: 1)
win.hasShadow = true
win.level = .floating
win.center()

let logo = NSTextField(labelWithString: "sample-text")
logo.font = NSFont.systemFont(ofSize: 32, weight: .bold)
logo.textColor = NSColor(calibratedWhite: 0.95, alpha: 1)
logo.alignment = .center
logo.frame = NSRect(x: 0, y: H - 96, width: W, height: 44)
win.contentView?.addSubview(logo)

let spinner = NSProgressIndicator()
spinner.style = .spinning
spinner.isIndeterminate = true
spinner.frame = NSRect(x: (W - 36) / 2, y: H - 160, width: 36, height: 36)
spinner.startAnimation(nil)
win.contentView?.addSubview(spinner)

win.makeKeyAndOrderFront(nil)
win.orderFrontRegardless()
NSApp.activate(ignoringOtherApps: true)

// ---- 拉起 Electron 主程序(重命名为 sample-text-electron) ----
let electronPath = Bundle.main.bundlePath + "/Contents/MacOS/sample-text-electron"
let signalFile = "/tmp/sample-text-ready-" + String(getpid()) + ".ready"

let task = Process()
task.executableURL = URL(fileURLWithPath: electronPath)
let launchTs = String(Int64(Date().timeIntervalSince1970 * 1000))
task.arguments = ["--splash-signal=" + signalFile, "--launch-ts=" + launchTs]
task.terminationHandler = { _ in }
do {
  try task.run()
} catch {
  exit(0)
}

// ---- 轮询就绪信号(由 Electron ready-to-show 时写入) ----
let deadline = Date().addingTimeInterval(12)
func check() {
  if FileManager.default.fileExists(atPath: signalFile) {
    try? FileManager.default.removeItem(atPath: signalFile)
    exit(0)
  }
  if Date() > deadline {
    exit(0)
  }
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { check() }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { check() }

app.run()