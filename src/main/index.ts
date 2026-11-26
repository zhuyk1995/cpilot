import { app, BrowserWindow, ipcMain, Menu, nativeImage, safeStorage, shell, Tray } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import type {
  ApplyOutcome,
  AppSettings,
  BackupSummary,
  LocalTargetId,
  PrefsSnapshot,
  RevertOutcome,
  VaultStatus
} from '../shared/local'
import type { DashboardResult, ModelCatalogResult } from '../shared/api'
import { ApiError } from './api/client'
import { buildAuthorizeUrl, createPkcePair, exchangeCode, isExpiringSoon, parseCallback, refreshTokenSet } from './api/auth'
import { fetchBalance, fetchEntitlements } from './api/billing'
import { fetchUsage, fetchUsageLogs } from './api/usage'
import { buildDashboard } from './dashboard'
import { clearAuth, readAuth, writeAuth, type SecretCipher } from './auth/store'
import { resolveProfile } from './auth/profile'
import { createModelCatalogClient } from './api/models'
import { applyTargets } from './local/apply'
import { getOrCreateDeviceId } from './local/device'
import { detectLocal } from './local/detect'
import { readManifest } from './local/manifest'
import { layoutFor } from './local/paths'
import { readPrefs, setDisabled, setOption } from './local/prefs'
import { clearApiKey, vaultStatus, writeApiKey } from './local/vault'
import { revertBackup } from './local/revert'
import { getLogDirectory, initLogger, log } from './logger'

const isMac = process.platform === 'darwin'
/** 开机自启时带此参数：只驻留托盘，不打开主窗口 */
const hiddenStart = process.argv.includes('--hidden')
/** 平台账户中心，同源反代 identity-api 的 /api/** */
const API_BASE = process.env['CPILOT_API_BASE'] ?? 'https://account.callfansai.com'
/** 平台 SSO（Keycloak）：realm consumer 下为桌面端单开的公共客户端 */
const SSO_ISSUER = process.env['CPILOT_SSO_ISSUER'] ?? 'https://sso.callfansai.com/realms/consumer'
const SSO_CLIENT_ID = process.env['CPILOT_SSO_CLIENT_ID'] ?? 'cpilot'
/** 桌面端回调：需要平台把该地址加入 redirect_uri 白名单 */
const LOGIN_PORT = Number(process.env['CPILOT_LOGIN_PORT'] ?? 53100)
const LOGIN_REDIRECT = `http://127.0.0.1:${LOGIN_PORT}/callback`

interface LoginResult {
  ok: boolean
  code?: string
  message?: string
  pending?: boolean
}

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

  /** 所有 HTTP 请求统一经此落日志；只含方法/路径/状态/耗时/错误码 */
  const httpLog = (line: string): void => log('http', line)

  ipcMain.handle('app:settings', async () => buildSettings())

  const modelClient = createModelCatalogClient({ baseUrl: API_BASE, logger: httpLog })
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

  /** 取可用令牌：过期则先刷新并落盘；失败视为未登录 */
  const currentAccessToken = async (): Promise<
    { ok: true; token: string } | { ok: false; code: string }
  > => {
    const auth = await readAuth(userDataDir, secretCipher)
    if (!auth) return { ok: false, code: 'unauthenticated' }
    if (!isExpiringSoon(auth)) return { ok: true, token: auth.accessToken }

    try {
      const refreshed = await refreshTokenSet({
        issuer: auth.issuer || SSO_ISSUER,
        clientId: auth.clientId || SSO_CLIENT_ID,
        refreshToken: auth.refreshToken,
        logger: httpLog
      })
      await writeAuth(userDataDir, secretCipher, { ...auth, ...refreshed })
      log('ipc', 'auth:refresh', 'ok')
      return { ok: true, token: refreshed.accessToken }
    } catch (error) {
      log('ipc', 'auth:refresh', 'failed', String(error))
      await clearAuth(userDataDir)
      return { ok: false, code: 'session_expired' }
    }
  }

  ipcMain.handle('api:dashboard', async (_event, payload: { sourceApp?: string } = {}): Promise<DashboardResult> => {
    const access = await currentAccessToken()
    if (!access.ok) {
      return {
        ok: false,
        code: access.code,
        message: access.code === 'unauthenticated' ? '需要登录后查看余额与用量' : '登录已过期，请重新登录'
      }
    }

    const client = { baseUrl: API_BASE, logger: httpLog }
    try {
      const data = await buildDashboard(
        {
          entitlements: () => fetchEntitlements(client, access.token),
          balance: () => fetchBalance(client, access.token),
          usage: (query) => fetchUsage(client, access.token, query),
          logs: (query) => fetchUsageLogs(client, access.token, query),
          now: () => new Date()
        },
        payload
      )
      log('ipc', 'api:dashboard', 'ok', `${data.requests.length} logs`)
      return { ok: true, data }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await clearAuth(userDataDir)
        return { ok: false, code: 'unauthenticated', message: '登录已失效，请重新登录' }
      }
      const apiError = error instanceof ApiError ? error : undefined
      log('ipc', 'api:dashboard', 'failed', apiError?.code ?? String(error))
      return {
        ok: false,
        code: apiError?.code ?? 'unknown',
        message: apiError?.message ?? String(error)
      }
    }
  })

  ipcMain.handle('auth:status', async () => {
    const auth = await readAuth(userDataDir, secretCipher)
    return {
      loggedIn: Boolean(auth),
      expiresAt: auth?.expiresAt ?? null,
      needsRefresh: auth ? isExpiringSoon(auth) : false
    }
  })

  /** 用户资料：平台 /me 优先，失败回退 idToken claims；两者都没有就返回空 */
  ipcMain.handle('auth:profile', async () => {
    const access = await currentAccessToken()
    const auth = await readAuth(userDataDir, secretCipher)
    const result = await resolveProfile(
      { token: access.ok ? access.token : undefined, idToken: auth?.idToken },
      { baseUrl: API_BASE, logger: httpLog }
    )
    log('ipc', 'auth:profile', result.source ?? 'none', result.code ?? '')
    return result
  })

  /**
   * 退出登录 = 撤销配置 + 清本地密钥 + 清令牌。
   * 远端密钥无法删除（个人账户只有一个主 Key，只有 rotate），文案里引导用户去官网处理。
   */
  ipcMain.handle('auth:logout', async () => {
    const layout = layoutFor(userDataDir)
    const entries = await readManifest(layout.manifestPath)
    const reverted: string[] = []
    const failed: string[] = []
    const seen = new Set<string>()

    // 每个目标只撤最近一次备份，避免把更早的历史状态盖回来
    for (const entry of [...entries].reverse()) {
      if (seen.has(entry.targetId)) continue
      seen.add(entry.targetId)

      const result = await revertBackup({ userDataDir, backupId: entry.backupId })
      if (result.ok) reverted.push(entry.targetId)
      else failed.push(entry.targetId)
    }

    await clearApiKey(userDataDir)
    await clearAuth(userDataDir)
    log('ipc', 'auth:logout', { reverted, failed })

    return { ok: true, reverted, failed }
  })

  let cancelLogin: ((result: LoginResult) => void) | null = null

  ipcMain.handle('auth:start', async () => {
    if (cancelLogin) {
      return { ok: false, code: 'already_pending', message: '登录已在进行中，请先在浏览器完成授权' }
    }

    const { verifier, challenge } = createPkcePair()
    const state = randomBytes(8).toString('hex')
    const nonce = randomBytes(8).toString('hex')
    const authUrl = buildAuthorizeUrl({
      issuer: SSO_ISSUER,
      clientId: SSO_CLIENT_ID,
      redirectUri: LOGIN_REDIRECT,
      state,
      nonce,
      codeChallenge: challenge
    })

    let server: ReturnType<typeof createServer> | undefined
    let settled = false
    let timer: NodeJS.Timeout | undefined

    const finish = (result: LoginResult): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      cancelLogin = null
      server?.close()
      mainWindow?.webContents.send('auth:result', result)
      log('ipc', 'auth:result', result.ok ? 'ok' : (result.code ?? 'failed'))
    }

    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', LOGIN_REDIRECT)
      if (url.pathname !== '/callback') {
        response.statusCode = 404
        response.end()
        return
      }

      const parsed = parseCallback(url.toString())
      response.setHeader('content-type', 'text/html; charset=utf-8')

      if (parsed.error) {
        response.end('<h3>登录未完成，请回到 CPilot 重试。</h3>')
        finish({ ok: false, code: parsed.error, message: parsed.errorDescription })
        return
      }
      if (parsed.state !== state) {
        response.end('<h3>状态校验失败，请回到 CPilot 重新登录。</h3>')
        finish({ ok: false, code: 'state_mismatch', message: '回调 state 与请求不一致' })
        return
      }
      if (!parsed.code) {
        response.end('<h3>缺少授权码。</h3>')
        finish({ ok: false, code: 'missing_code', message: '回调缺少 code' })
        return
      }

      void exchangeCode({
        issuer: SSO_ISSUER,
        clientId: SSO_CLIENT_ID,
        redirectUri: LOGIN_REDIRECT,
        code: parsed.code,
        verifier,
        logger: httpLog
      })
        .then(async (tokens) => {
          await writeAuth(userDataDir, secretCipher, {
            ...tokens,
            issuer: SSO_ISSUER,
            clientId: SSO_CLIENT_ID
          })
          response.end('<h3>登录成功，可以关闭此页面回到 CPilot。</h3>')
          finish({ ok: true })
        })
        .catch((error: unknown) => {
          response.end('<h3>换取令牌失败，请回到 CPilot 查看提示。</h3>')
          finish({ ok: false, code: 'token_exchange_failed', message: String(error) })
        })
    })

    const listening = await new Promise<boolean>((resolve) => {
      server?.once('error', () => resolve(false))
      server?.listen(LOGIN_PORT, '127.0.0.1', () => resolve(true))
    })

    if (!listening) {
      return {
        ok: false,
        code: 'port_unavailable',
        message: `回调端口 ${LOGIN_PORT} 被占用，请关闭占用程序后重试`
      }
    }

    timer = setTimeout(() => {
      finish({
        ok: false,
        code: 'login_timeout',
        message: `等待授权超时。若浏览器显示 redirect_uri 不合法，说明平台尚未把 ${LOGIN_REDIRECT} 加入白名单。`
      })
    }, 90_000)

    cancelLogin = finish

    void shell.openExternal(authUrl)
    // 立即返回，结果通过 auth:result 事件回推，避免界面卡在「正在唤起浏览器」
    return { ok: true, pending: true }
  })

  ipcMain.handle('auth:cancel', async () => {
    cancelLogin?.({ ok: false, code: 'cancelled', message: '已取消登录' })
    return { ok: true }
  })

  ipcMain.handle('vault:status', async (): Promise<VaultStatus> =>
    vaultStatus(userDataDir, secretCipher)
  )

  ipcMain.handle('vault:set', async (_event, key: string) => {
    try {
      const status = await writeApiKey(userDataDir, secretCipher, key)
      log('ipc', 'vault:set', 'ok', `hint=${status.hint ?? ''}`)
      return { ok: true, status }
    } catch (error) {
      log('ipc', 'vault:set', 'failed')
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('vault:clear', async () => {
    await clearApiKey(userDataDir)
    log('ipc', 'vault:clear')
    return { ok: true }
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
