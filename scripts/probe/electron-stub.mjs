// 最小 electron 替身：shell.openPath 真的去启动进程，其余只求能加载
import { spawn } from 'node:child_process'

export const app = {
  getPath: () => `${process.env.APPDATA}/onekit`,
  getAppPath: () => process.cwd(),
  getVersion: () => '0.1.1',
  isPackaged: false
}
export const shell = {
  openPath: async (path) => {
    // 用 cmd start 模拟 ShellExecute：带工作目录、走文件关联，比裸 spawn 更接近真实行为
    spawn('cmd.exe', ['/c', 'start', '', path], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref()
    return ''
  }
}
export const nativeImage = {
  // 探测脚本里不需要真图标：isEmpty 返回 true，readAppIcon 会直接放弃
  createFromPath: () => ({
    isEmpty: () => true,
    getSize: () => ({ width: 0, height: 0 }),
    resize: () => ({ getSize: () => ({ width: 0, height: 0 }), toBitmap: () => Buffer.alloc(0), toDataURL: () => '' }),
    toBitmap: () => Buffer.alloc(0),
    toDataURL: () => ''
  }),
  createEmpty: () => ({ resize: () => ({}) })
}
export const ipcMain = { handle: () => {}, on: () => {} }
export const safeStorage = { isEncryptionAvailable: () => false, encryptString: () => Buffer.from(''), decryptString: () => '' }
export const BrowserWindow = class {}
export const Tray = class {}
export const Menu = { buildFromTemplate: () => ({}) }
export const nativeTheme = { themeSource: 'system', shouldUseDarkColors: false, on: () => {} }
export const Notification = class {}
export const dialog = {}
export default { app, shell, nativeImage, ipcMain, safeStorage, BrowserWindow, Tray, Menu, nativeTheme, Notification, dialog }
