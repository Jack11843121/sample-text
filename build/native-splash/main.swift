import Cocoa

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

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

// 正常运行事件循环；父进程(Electron 主进程)会在窗口就绪后 kill 本进程
app.run()
