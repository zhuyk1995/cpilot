import { app, BrowserWindow, ipcMain, Menu, nativeImage, safeStorage, shell, Tray } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type {
  ApplyOutcome,
  AppSettings,
  BackupSummary,
  LocalTargetId,
  PrefsSnapshot,
  RevertOutcome
} from '../shared/local'
import type { ModelCatalogResult } from '../shared/api'
import { ApiError } from './api/client'
import { isExpiringSoon } from './api/auth'
import { clearAuth, readAuth, type SecretCipher } from './auth/store'
import { createModelCatalogClient } from './api/models'
import { applyTargets } from './local/apply'
import { getOrCreateDeviceId } from './local/device'
import { detectLocal } from './local/detect'
import { readManifest } from './local/manifest'
import { layoutFor } from './local/paths'
import { readPrefs, setDisabled, setOption } from './local/prefs'
import { revertBackup } from './local/revert'
import { getLogDirectory, initLogger, log } from './logger'

const isMac = process.platform === 'darwin'
/** 开机自启时带此参数：只驻留托盘，不打开主窗口 */
const hiddenStart = process.argv.includes('--hidden')
/** 平台账户中心，同源反代 identity-api 的 /api/** */
const API_BASE = process.env['CPILOT_API_BASE'] ?? 'https://account.callfansai.com'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let userDataDir = ''

/** 令牌加密：有系统密钥库就用 safeStorage，否则退化为 base64（仅开发环境可能命中） */
const secretCipher: SecretCipher = {
  encrypt: (plain) =>
    safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(plain).toString('base64')
      : Buffer.from(plain, 'utf8').toString('base64'),
  decrypt: (value) => {
    const buffer = Buffer.from(value, 'base64')
    return safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(buffer)
      : buffer.toString('utf8')
  }
}

function trayIcon(): Electron.NativeImage {
  const candidates = [
    join(process.resourcesPath ?? '', 'icon.png'),
    join(app.getAppPath(), 'build', 'icon.png')
  ]
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      return nativeImage.createFromPath(candidate).resize({ width: 16, height: 16 })
    }
  }
  return nativeImage.createEmpty()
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
    if (!hiddenStart) mainWindow?.show()
    log('window', 'ready', { platform: process.platform, hiddenStart })
  })

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('win:maximized', true)
  })
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('win:maximized', false)
  })

  // 关闭窗口 = 收进托盘；真正的退出只走托盘菜单或设置页的「退出」
  mainWindow.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    mainWindow?.hide()
    log('window', 'hidden to tray')
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function showMainWindow(): void {
  if (!mainWindow) {
    createWindow()
    return
  }
  mainWindow.show()
  mainWindow.focus()
}

function setupTray(): void {
  try {
    tray = new Tray(trayIcon())
    tray.setToolTip('CPilot')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '打开主窗口', click: () => showMainWindow() },
        { type: 'separator' },
        {
          label: '退出 CPilot',
          click: () => {
            quitting = true
            app.quit()
          }
        }
      ])
    )
    tray.on('click', () => showMainWindow())
    log('tray', 'created')
  } catch (error) {
    log('tray', 'failed', String(error))
  }
}

function autoStartEnabled(): boolean {
  return app.getLoginItemSettings().openAtLogin
}

function setAutoStart(enabled: boolean): void {
  app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] })
  log('autostart', enabled ? 'enabled' : 'disabled')
}

async function buildSettings(): Promise<AppSettings> {
  const device = await getOrCreateDeviceId(userDataDir)
  return {
    version: app.getVersion(),
    platform: process.platform,
    autoStart: autoStartEnabled(),
    logDir: getLogDirectory(),
    device: { id: device.id, short: device.short, createdAt: device.createdAt }
  }
}

async function registerIpc(): Promise<void> {
  ipcMain.on('win:minimize', () => mainWindow?.minimize())
  ipcMain.on('win:maximize', () => {
    if (!mainWindow) return
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  })
  ipcMain.on('win:close', () => mainWindow?.close())

  ipcMain.handle('local:detect', async () => {
    const report = await detectLocal()
    log('ipc', 'local:detect', `${report.durationMs}ms`)
    return report
  })

  ipcMain.handle('app:settings', async () => buildSettings())

  const modelClient = createModelCatalogClient({ baseUrl: API_BASE })
  ipcMain.handle('api:models', async (): Promise<ModelCatalogResult> => {
    try {
      const catalog = await modelClient.fetchCatalog()
      log('ipc', 'api:models', `${catalog.models.length} models`)
      return { ok: true, catalog }
    } catch (error) {
      const apiError = error instanceof ApiError ? error : undefined
      log('ipc', 'api:models', 'failed', apiError?.code ?? String(error))
      return {
        ok: false,
        code: apiError?.code ?? 'unknown',
        message: apiError?.message ?? String(error)
      }
    }
  })

  ipcMain.handle('app:autostart:set', async (_event, enabled: boolean) => {
    setAutoStart(enabled)
    return autoStartEnabled()
  })

  ipcMain.handle('app:open-logs', async () => {
    const dir = getLogDirectory()
    const error = await shell.openPath(dir)
    log('ipc', 'app:open-logs', dir, error || 'ok')
    return { ok: !error, message: error || undefined }
  })

  ipcMain.on('app:quit', () => {
    quitting = true
    app.quit()
  })

  ipcMain.handle('auth:status', async () => {
    const auth = await readAuth(userDataDir, secretCipher)
    return {
      loggedIn: Boolean(auth),
      expiresAt: auth?.expiresAt ?? null,
      needsRefresh: auth ? isExpiringSoon(auth) : false
    }
  })

  ipcMain.handle('auth:logout', async () => {
    await clearAuth(userDataDir)
    log('ipc', 'auth:logout')
    return { ok: true }
  })

  ipcMain.handle('auth:start', async () => {
    // 回调白名单未开通前不发起授权，避免用户跳到 Keycloak 报错页
    log('ipc', 'auth:start', 'blocked: redirect_uri not whitelisted')
    return {
      ok: false,
      code: 'login_not_configured',
      message:
        '桌面端登录待平台开通回调地址：需要把 http://127.0.0.1:<端口>/callback 加入 redirect_uri 白名单。'
    }
  })

  ipcMain.handle('local:device', async () => {
    const device = await getOrCreateDeviceId(userDataDir)
    return { id: device.id, short: device.short, createdAt: device.createdAt }
  })

  ipcMain.handle('local:backups', async (): Promise<BackupSummary[]> => {
    const layout = layoutFor(userDataDir)
    const entries = await readManifest(layout.manifestPath)
    return entries.map((entry) => ({
      backupId: entry.backupId,
      targetId: entry.targetId as LocalTargetId,
      createdAt: entry.createdAt,
      sourcePath: entry.sourcePath
    }))
  })

  ipcMain.handle(
    'local:apply',
    async (
      _event,
      payload: { targetIds: LocalTargetId[]; baseUrl: string; token: string }
    ): Promise<ApplyOutcome> => {
      const result = await applyTargets({
        userDataDir,
        targetIds: payload.targetIds,
        values: { baseUrl: payload.baseUrl, token: payload.token }
      })
      log('ipc', 'local:apply', result.ok ? 'ok' : (result.failure?.code ?? 'failed'))

      return {
        ok: result.ok,
        backupId: result.backupId,
        message: result.failure?.message,
        changes: result.diffs
          .filter((diff) => diff.changed)
          .map((diff) => ({
            targetId: diff.targetId,
            path: diff.path,
            changedLines: diff.lines.length
          }))
      }
    }
  )

  ipcMain.handle('prefs:read', async (): Promise<PrefsSnapshot> => {
    const prefs = await readPrefs(userDataDir)
    return { options: prefs.options, disabled: prefs.disabled }
  })

  ipcMain.handle(
    'prefs:set-option',
    async (_event, payload: { appId: string; optionId: string; value: boolean }) => {
      const prefs = await setOption(userDataDir, payload.appId, payload.optionId, payload.value)
      log('ipc', 'prefs:set-option', payload.appId, payload.optionId, payload.value)
      return { options: prefs.options, disabled: prefs.disabled }
    }
  )

  ipcMain.handle(
    'prefs:set-disabled',
    async (_event, payload: { appId: string; disabled: boolean }) => {
      const prefs = await setDisabled(userDataDir, payload.appId, payload.disabled)
      log('ipc', 'prefs:set-disabled', payload.appId, payload.disabled)
      return { options: prefs.options, disabled: prefs.disabled }
    }
  )

  ipcMain.handle('local:revert', async (_event, backupId: string): Promise<RevertOutcome> => {
    const result = await revertBackup({ userDataDir, backupId })
    log('ipc', 'local:revert', result.ok ? 'ok' : (result.failure?.code ?? 'failed'))
    return {
      ok: result.ok,
      restoredPath: result.restoredPath,
      alreadyRestored: result.alreadyRestored,
      message: result.failure?.message
    }
  })
}

const gotLock = app.requestSingleInstanceLock()

if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())

  void app.whenReady().then(async () => {
    userDataDir = app.getPath('userData')
    initLogger(userDataDir)
    log('app', 'ready', { version: app.getVersion(), userDataDir })
    log('app', 'login item', { openAtLogin: autoStartEnabled() })

    await registerIpc()
    createWindow()
    setupTray()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
      else showMainWindow()
    })
  })

  app.on('before-quit', () => {
    quitting = true
  })
}
