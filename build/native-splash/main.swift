import Cocoa

// 原生启动器：点击即秒开 native 窗口(约 20ms)，显示背景图 + sample-text + 真实进度条。
// 拉起 Electron 后，轮询 Electron 写出的「进度文件」更新进度条与阶段文案，
// 等 Electron 写出「就绪信号」后关闭并退出。

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

let W: CGFloat = 600
let H: CGFloat = 420

let win = NSWindow(
  contentRect: NSRect(x: 0, y: 0, width: W, height: H),
  styleMask: [.borderless],
  backing: .buffered,
  defer: false
)
win.isOpaque = true
win.backgroundColor = NSColor(calibratedWhite: 0.94, alpha: 1)
win.hasShadow = true
win.level = .floating
win.center()

// ---- 背景图 ----
let imgPath = Bundle.main.bundlePath + "/Contents/Resources/native-splash/splash-bg.png"
if let img = NSImage(contentsOfFile: imgPath) {
  let iv = NSImageView(frame: NSRect(x: 0, y: 0, width: W, height: H))
  iv.image = img
  iv.imageScaling = .scaleAxesIndependently
  win.contentView?.addSubview(iv)
}

// ---- 中间 sample-text 标题(半透明白底保证清晰) ----
let pill = NSView(frame: NSRect(x: W * 0.18, y: H * 0.46, width: W * 0.64, height: 70))
pill.wantsLayer = true
pill.layer?.backgroundColor = NSColor(calibratedWhite: 1, alpha: 0.60).cgColor
pill.layer?.cornerRadius = 16
win.contentView?.addSubview(pill)

let title = NSTextField(labelWithString: "sample-text")
title.font = NSFont.systemFont(ofSize: 38, weight: .bold)
title.textColor = NSColor(calibratedRed: 0.12, green: 0.12, blue: 0.15, alpha: 1)
title.alignment = .center
title.frame = NSRect(x: 0, y: H * 0.49, width: W, height: 46)
win.contentView?.addSubview(title)

// ---- 进度条(真实进度，蓝色) ----
let progress = NSProgressIndicator(frame: NSRect(x: W * 0.24, y: H * 0.32, width: W * 0.52, height: 10))
progress.style = .bar
progress.isIndeterminate = false
progress.minValue = 0
progress.maxValue = 100
progress.doubleValue = 0
win.contentView?.addSubview(progress)

// ---- 阶段文案 ----
let stageLabel = NSTextField(labelWithString: "正在启动…")
stageLabel.font = NSFont.systemFont(ofSize: 13, weight: .medium)
stageLabel.textColor = NSColor(calibratedRed: 0.28, green: 0.30, blue: 0.34, alpha: 1)
stageLabel.alignment = .center
stageLabel.frame = NSRect(x: 0, y: H * 0.22, width: W, height: 20)
win.contentView?.addSubview(stageLabel)

win.makeKeyAndOrderFront(nil)
win.orderFrontRegardless()
NSApp.activate(ignoringOtherApps: true)

// ---- 拉起 Electron 主程序(重命名为 sample-text-electron) ----
let electronPath = Bundle.main.bundlePath + "/Contents/MacOS/sample-text-electron"
let progressFile = "/tmp/sample-text-progress-" + String(getpid()) + ".progress"
let signalFile = "/tmp/sample-text-ready-" + String(getpid()) + ".ready"

let task = Process()
task.executableURL = URL(fileURLWithPath: electronPath)
let launchTs = String(Int64(Date().timeIntervalSince1970 * 1000))
task.arguments = ["--splash-signal=" + signalFile, "--launch-ts=" + launchTs, "--progress-file=" + progressFile]
task.terminationHandler = { _ in }
do {
  try task.run()
} catch {
  exit(0)
}

// ---- 轮询真实进度 + 就绪信号 ----
let deadline = Date().addingTimeInterval(12)
func poll() {
  // 读取真实进度(Electron 每阶段写 "pct|文案")
  if let content = try? String(contentsOfFile: progressFile, encoding: .utf8) {
    let lines = content.split(separator: "\n")
    if let last = lines.last {
      let parts = last.split(separator: "|")
      if parts.count >= 2, let pct = Double(parts[0]) {
        progress.doubleValue = pct
        stageLabel.stringValue = String(parts[1])
      }
    }
  }
  // 就绪则退出
  if FileManager.default.fileExists(atPath: signalFile) {
    try? FileManager.default.removeItem(atPath: signalFile)
    try? FileManager.default.removeItem(atPath: progressFile)
    exit(0)
  }
  if Date() > deadline {
    exit(0)
  }
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { poll() }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { poll() }

app.run()