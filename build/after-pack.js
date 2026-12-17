const { execSync } = require('child_process')
const fs = require('fs')
const path = require('path')

// afterPack：把 Electron 主二进制重命名，让原生启动器成为 .app 入口（毫秒级 splash）
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  const appName = context.packager.appInfo.productFilename // sample-text
  const appPath = path.join(context.appOutDir, appName + '.app')
  const macosDir = path.join(appPath, 'Contents', 'MacOS')
  const electronBin = path.join(macosDir, appName) // 原 Electron 主二进制
  const renamedElectron = path.join(macosDir, appName + '-electron') // 重命名后
  const launcherSrc = path.join(context.packager.projectDir, 'build', 'native-splash', 'sample-text-splash')

  try {
    // 1. Electron 二进制重命名
    fs.renameSync(electronBin, renamedElectron)
    // 2. 原生启动器占据主可执行位置
    fs.copyFileSync(launcherSrc, electronBin)
    fs.chmodSync(electronBin, 0o755)
    // 3. ad-hoc 签名（带正确 appId 身份）
    try {
      execSync(`codesign --force --deep --sign - --identifier ${context.packager.appInfo.appId} "${appPath}"`, { stdio: 'ignore' })
    } catch {
      /* 签名失败不阻断打包 */
    }
    console.log('[afterPack] 原生启动器已就位：', appName)
  } catch (e) {
    console.warn('[afterPack] 启动器注入失败(回退到默认启动)：', e && e.message)
  }
}