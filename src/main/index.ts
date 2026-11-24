import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'

const isMac = process.platform === 'darwin'
let mainWindow: BrowserWindow | null = null

function log(...args: unknown[]): void {
  console.log('[main]', ...args)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 1040,
    minHeight: 700,
    show: false,
    backgroundColor: '#F5F2EC',
    autoHideMenuBar: true,
    ...(isMac
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 14 } }
      : { frame: false }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    log('window ready', { platform: process.platform, size: mainWindow?.getSize() })
  })

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('win:maximized', true)
    log('[ipc] maximize')
  })
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('win:maximized', false)
    log('[ipc] unmaximize')
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    log('loading dev renderer', devUrl)
    void mainWindow.loadURL(devUrl)
  } else {
    log('loading packaged renderer')
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

ipcMain.on('win:minimize', () => {
  log('[ipc] minimize')
  mainWindow?.minimize()
})

ipcMain.on('win:maximize', () => {
  if (!mainWindow) return
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize()
  } else {
    mainWindow.maximize()
  }
})

ipcMain.on('win:close', () => {
  log('[ipc] close')
  mainWindow?.close()
})

app.whenReady().then(() => {
  log('app ready', { version: app.getVersion() })
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})