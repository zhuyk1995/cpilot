import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  safeStorage,
  shell,
  Tray
} from 'electron'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  AppSettings,
  BackupSummary,
  LocalAppState,
  LocalTargetId,
  PrefsSnapshot,
  RevertOutcome,
  VaultStatus
} from '../shared/local'
import { runAlertCheck, type Alert, type AlertSnapshot } from '../shared/alerts.ts'
import {
  buildTrayMenu,
  tooltipFor,
  type TrayMenuState,
  type TrayStats
} from '../shared/tray.ts'
import { shouldAnnounceWhatsNew } from '../shared/changelog.ts'
import {
  isThemePreference,
  resolveTheme,
  THEME_BACKGROUND,
  type AppearanceSnapshot,
  type ResolvedTheme,
  type ThemePreference
} from '../shared/appearance.ts'
import type { DashboardResult, ModelCatalogResult } from '../shared/api'
import { ApiError } from './api/client'
import { createIpcRegistrar } from './ipc'
import { errorText, normalizeErrorCode, withErrorCopy } from '../shared/errors.ts'
import { revealApiKey } from './api/api-key'
import {
  buildAuthorizeUrl,
  createPkcePair,
  exchangeCode,
  isExpiringSoon,
  nonceMatches,
  parseCallback,
  refreshTokenSet
} from './api/auth'
import { fetchBalance, fetchEntitlements } from './api/billing'
import { fetchUsage, fetchUsageLogs } from './api/usage'
import { buildDashboard } from './dashboard'
import { buildLogPage, buildModelOptions, failedLogPage, normalizeQuery } from './request-log'
import type {
  RequestLogModelOptions,
  RequestLogPage,
  RequestLogQuery
} from '../shared/requests'
import { buildDiagnosticsBundle } from './diagnostics/bundle'
import { clearAuth, readAuth, writeAuth, type SecretCipher } from './auth/store'
import { resolveProfile } from './auth/profile'
import { createModelCatalogClient } from './api/models'
import { readAccess, writeAccess } from './local/access'
import { autoProvisionInstalled, type AutoProvisionResult } from './local/autoprovision'
import { rotatePrimaryKey, type RotateOutcome } from './local/rotate'
import { getOrCreateDeviceId } from './local/device'
import { detectLocal, detectLocalFast } from './local/detect'
import { migrateLegacyUserData } from './userdata-migration'
import { forgetInstallHint } from './local/install-hints'
import { invalidateInventoryCache, setInventoryCacheDir } from './local/inspect'
import { gatewaySettings, readGateway, writeGateway } from './local/gateway'
import { SELF_MANAGED_TARGETS } from '../shared/provision'
import { installApp, installerInfo, uninstallApp } from './install/apps'
import { appendInstallLog } from './install/install-log'
import { planUninstall, uninstallCpilot } from './uninstall'
import { revertForUninstall } from './local/uninstall-plan'
import { clearAgentState } from './local/agent-state'
import { openApp } from './local/launch'
import { restartApp } from './local/process'
import { fetchModels, probeGateway } from './local/probe'
import { readManifest } from './local/manifest'
import { layoutFor } from './local/paths'
import {
  alertPrefs,
  readPrefs,
  setAlertsEnabled,
  setChecklistDone,
  setDiagnosticsExport,
  setDisabled,
  setLastSeenVersion,
  setModelPreference,
  setOption,
  setTheme,
  setWizardDone,
  dismissModelPreferencePrompt,
  recordModelWrite,
  writeAlertLog,
  type Prefs
} from './local/prefs'
import { appendModelPrefLog } from './local/model-pref-log'
import { ensureLegacyModelPreference, planModelFor } from './local/model-preference'
import { isModelPreferenceId, type ModelPreferenceId } from '../shared/model-preset.ts'
import { clearApiKey, readApiKey, vaultStatus, writeApiKey } from './local/vault'
import { revertBackup } from './local/revert'
import { getLogDirectory, initLogger, log } from './logger'
import { createUpdater, type Updater } from './update'
import { UPDATE_FEED_URL, isLegacySource, migrateFeedUrl } from './update/source'
import type { DownloadProgress, InstallResult, UpdateCheckResult } from '../shared/update'

const isMac = process.platform === 'darwin'
/** 开机自启时带此参数：只驻留托盘，不打开主窗口 */
const hiddenStart = process.argv.includes('--hidden')
/** 平台账户中心（正式域名待定，可用 CPILOT_API_BASE 覆盖，不要在界面上展示） */
const API_BASE = process.env['CPILOT_API_BASE'] ?? 'https://account.callfansai.com'
/** 平台 SSO（Keycloak）：realm consumer 下为桌面端单开的公共客户端 */
const SSO_ISSUER = process.env['CPILOT_SSO_ISSUER'] ?? 'https://sso.callfansai.com/realms/consumer'
const SSO_CLIENT_ID = process.env['CPILOT_SSO_CLIENT_ID'] ?? 'cpilot'
/** 桌面端回调：需要平台把该地址加入 redirect_uri 白名单 */
const LOGIN_PORT = Number(process.env['CPILOT_LOGIN_PORT'] ?? 53100)
const LOGIN_REDIRECT = `http://127.0.0.1:${LOGIN_PORT}/callback`

/**
 * 更新源配置。
 *
 * 安装包与清单同放在国内 HTTPS 静态目录（Gitee Release 单附件 100M 且企业仓库不公开，用不了）。
 * 旧源 47.87.66.98:3000 是境外明文 HTTP，实测仅 ~6 KB/s，已弃用；
 * 换源只改 update/source.ts 的 UPDATE_FEED_URL 一处，或打包后改 resources/update-feed.txt。
 */
const DEFAULT_UPDATE_FEED = UPDATE_FEED_URL

/**
 * 清单地址优先级：环境变量 > 安装目录里的 update-feed.txt > 打包时的默认值。
 * update-feed.txt 是为了「换了服务器/端口/域名」时运维改一行文本就能切，不用重新出包。
 *
 * 旧源自动迁移：已安装用户的 update-feed.txt 里可能仍是 47 开头，
 * 这里就地映射到国内源，**无需重装、无需手改文件**；环境变量是用户显式指定，保持原样不覆盖。
 */
function resolveUpdateFeed(): string {
  const fromEnv = process.env['CPILOT_UPDATE_FEED']
  if (fromEnv) return fromEnv

  const candidates = [
    join(process.resourcesPath ?? '', 'update-feed.txt'),
    join(app.getAppPath(), 'build', 'update-feed.txt')
  ]
  for (const file of candidates) {
    if (!file || !existsSync(file)) continue
    const url = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => /^https?:\/\//.test(line))
    if (!url) continue
    if (isLegacySource(url)) {
      const migrated = migrateFeedUrl(url)
      log('update', `feed migrated: ${url} -> ${migrated}`)
      return migrated
    }
    return url
  }
  return DEFAULT_UPDATE_FEED
}

const UPDATE_CONFIG = {
  apiBase: process.env['CPILOT_UPDATE_API'] ?? 'https://gitee.com/api/v5',
  owner: process.env['CPILOT_UPDATE_OWNER'] ?? 'callfans',
  repo: process.env['CPILOT_UPDATE_REPO'] ?? 'cpilot',
  token: process.env['CPILOT_GITEE_TOKEN'],
  manifestUrl: resolveUpdateFeed()
}
/**
 * 版本检查间隔：3 分钟。
 * 原来 6 小时是为了省请求，代价是发版后要等半天才有人看到提示；
 * 清单只是几 KB 的静态文件，三分钟一次的请求量可以接受。
 * 重复的「已是最新」不会重复写日志，同一个新版本也只通知一次（见 update/index.ts）。
 */
const UPDATE_INTERVAL = 3 * 60_000

/**
 * 启动后的后台任务排队执行：等首屏绘制完再开始，彼此错开 600ms。
 *
 * 以前是 5s / 6s / 20s 三个各跑各的定时器——低配机器上它们和首屏抢 CPU 与网络，
 * 用户看到的就是"窗口出来了但半天点不动"。排队后顺序固定，也不再依赖魔法数字。
 */
function queueStartupTasks(tasks: Array<() => Promise<unknown> | unknown>): void {
  const start = (): void => {
    let index = 0
    const next = (): void => {
      const task = tasks[index]
      index += 1
      if (!task) return
      Promise.resolve()
        .then(task)
        .catch((error: unknown) => log('app', 'startup task failed', String(error)))
        .finally(() => setTimeout(next, 600))
    }
    setTimeout(next, 200)
  }

  if (mainWindow?.webContents.isLoading()) {
    mainWindow.webContents.once('did-finish-load', start)
  } else {
    start()
  }
}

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
/** 后台补刷的单飞句柄：避免焦点/首屏/手动重探并发拉起多次系统查询 */
let detecting: Promise<void> | undefined
let updater: Updater | null = null
/** 启动检查时窗口可能还没建好，先把结果攒着，等渲染进程就绪后主动来取 */
let pendingUpdate: UpdateCheckResult | null = null
/** 刚更新过：等界面来取一次「本次更新内容」；取过（或用户关掉）就清空 */
let pendingWhatsNew: { from: string; to: string } | null = null
/** 余额/预算提醒的执行入口：由 registerIpc 注入（需要它内部的取数闭包） */
let alertRunner: (() => Promise<void>) | null = null

/** 界面偏好快照：五处 handler 共用，避免各写一份漏字段 */
function prefsSnapshot(prefs: Prefs): PrefsSnapshot {
  return {
    options: prefs.options,
    disabled: prefs.disabled,
    ...(prefs.modelPreference
      ? {
          modelPreference: {
            id: prefs.modelPreference.id,
            source: prefs.modelPreference.source,
            chosenAt: prefs.modelPreference.chosenAt
          }
        }
      : {}),
    ...(prefs.modelPreferencePromptDismissedAt
      ? { modelPreferencePromptDismissedAt: prefs.modelPreferencePromptDismissedAt }
      : {})
  }
}

/** 提醒的节奏：启动 12 秒后先查一次，之后每 3 小时一次（托盘常驻也能收到） */
const ALERT_INTERVAL = 3 * 60 * 60_000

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

/**
 * 自动配置串行队列：登录、安装完成、启动补齐三处都会触发，
 * 串起来跑避免同一文件被并发写。成功写入后通知界面刷新。
 */
let provisionQueue: Promise<unknown> = Promise.resolve()

function runAutoProvision(
  options: { only?: LocalTargetId; force?: boolean } = {}
): Promise<AutoProvisionResult> {
  const task = provisionQueue.then(async () => {
    // 目录只取一次：每个目标各打一次接口既慢又可能拿到不同快照
    const catalog = await modelClient.fetchCatalog().catch(() => null)
    const result = await autoProvisionInstalled(userDataDir, secretCipher, {
      ...options,
      catalog
    }).catch(
      (): AutoProvisionResult => ({
        total: 0,
        okCount: 0,
        applied: [],
        failed: [],
        message: ''
      })
    )
    log('ipc', 'local:auto-provision', `${result.okCount}/${result.total}`, result.skipped ?? '')
    if (result.okCount > 0) {
      mainWindow?.webContents.send('local:provisioned', result)
      // 接入状态变了，托盘里的应用列表与用量都要跟着变
      void refreshTray()
    }
    return result
  })
  provisionQueue = task.catch(() => undefined)
  return task
}

/**
 * 打包内的应用图标：托盘与窗口（任务栏）共用同一份 png。
 *
 * 之前窗口没设 icon，Windows 上任务栏取的是 exe 内嵌图标——换图标出包后，
 * 只要 Windows 图标缓存还认旧的 exe，任务栏就一直是老图标。设上 icon 之后
 * 任务栏跟着包内的 icon.png 走，与托盘保持一致。
 */
function appIconPath(): string | undefined {
  const candidates = [
    join(process.resourcesPath ?? '', 'icon.png'),
    join(app.getAppPath(), 'build', 'icon.png')
  ]
  return candidates.find((candidate) => candidate && existsSync(candidate))
}

function trayIcon(): Electron.NativeImage {
  const path = appIconPath()
  if (!path) return nativeImage.createEmpty()
  return nativeImage.createFromPath(path).resize({ width: 16, height: 16 })
}

/** 当前实际生效的主题：themeSource 已经等于用户偏好（system 时由系统决定明暗） */
function currentTheme(): ResolvedTheme {
  return resolveTheme(nativeTheme.themeSource, nativeTheme.shouldUseDarkColors)
}

/** 窗口底色跟着主题走：拖窗口 / 调整大小时露出的边就是这个颜色 */
function syncWindowTheme(): void {
  mainWindow?.setBackgroundColor(THEME_BACKGROUND[currentTheme()])
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 1040,
    minHeight: 700,
    show: false,
    backgroundColor: THEME_BACKGROUND[currentTheme()],
    // 任务栏/Alt+Tab 用这张图，不再依赖 exe 内嵌图标（见 appIconPath 注释）
    icon: appIconPath(),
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

/**
 * 系统通知：点一下把窗口叫出来并跳到概览。
 * Windows 上要能出 toast，需要应用有 AUMID（NSIS 安装时写入快捷方式），见 whenReady 里的 setAppUserModelId。
 */
function showAlertNotification(alert: Alert): boolean {
  if (!Notification.isSupported()) {
    log('alerts', 'notification unsupported')
    return false
  }
  try {
    const notification = new Notification({
      title: alert.title,
      body: alert.body,
      silent: false
    })
    notification.on('click', () => {
      showMainWindow()
      mainWindow?.webContents.send('app:navigate', '/overview')
    })
    notification.show()
    return true
  } catch (error) {
    log('alerts', 'notification failed', error instanceof Error ? error.message : String(error))
    return false
  }
}

/** 所有 HTTP 请求统一经此落日志；只含方法/路径/状态/耗时/错误码 */
const httpLog = (line: string): void => log('http', line)

/**
 * 平台模型目录客户端：自带 60 秒缓存。
 * 放在模块作用域是因为 runAutoProvision（模块作用域）也要用它取目录，
 * 而 registerIpc 里的 api:models 复用同一实例即可。
 */
const modelClient = createModelCatalogClient({ baseUrl: API_BASE, logger: httpLog })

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

/**
 * 概览数据：登录态、接口错误都收敛成 DashboardResult。
 * 界面（api:dashboard）、余额提醒、托盘菜单共用这一份实现，避免多套取数口径。
 */
const loadDashboard = async (
  payload: { sourceApp?: string } = {}
): Promise<DashboardResult> => {
  const access = await currentAccessToken()
  if (!access.ok) {
    // 文案由统一映射表给出，这里只负责选码
    return { ok: false, code: access.code }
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
      log('ipc', 'api:dashboard', 'failed', error.code)
      return { ok: false, code: 'session_expired' }
    }
    const apiError = error instanceof ApiError ? error : undefined
    log('ipc', 'api:dashboard', 'failed', apiError?.code ?? String(error))
    return { ok: false, code: apiError?.code ?? 'unknown' }
  }
}

interface TrayAppEntry {
  label: string
  state: LocalAppState
}

/**
 * 托盘菜单的当前内容。
 * 取数失败时**保留上一次的值**：托盘里永远不出现错误文案，也没必要打扰用户。
 */
let trayStats: TrayStats | null = null
let trayApps: TrayAppEntry[] = []
let trayUpdateVersion = ''

/** 托盘里的今日用量：启动后先取一次，之后每小时一次 */
const TRAY_REFRESH_INTERVAL = 60 * 60_000

function currentTrayState(): TrayMenuState {
  return {
    stats: trayStats,
    apps: trayApps.map((item) => ({ id: item.state.id, label: item.label })),
    updateVersion: trayUpdateVersion
  }
}

function rebuildTrayMenu(): void {
  if (!tray) return
  const state = currentTrayState()
  const template = buildTrayMenu(state).map(
    (entry): Electron.MenuItemConstructorOptions => {
      switch (entry.kind) {
        case 'separator':
          return { type: 'separator' }
        case 'stats':
        case 'header':
          // 只读信息：禁用态，点不动
          return { label: entry.label, enabled: false }
        case 'app': {
          const target = trayApps.find((item) => item.state.id === entry.appId)
          return {
            label: entry.label,
            click: () => {
              if (target) void launchFromTray(target.state)
            }
          }
        }
        case 'update':
          return { label: entry.label, click: () => openUpdateFromTray() }
        case 'action':
          return { label: entry.label, click: () => runTrayAction(entry.action) }
        default: {
          // 新增菜单类型时这里会编译不过，避免悄悄少一项
          const exhaustive: never = entry
          return exhaustive
        }
      }
    }
  )
  tray.setContextMenu(Menu.buildFromTemplate(template))
  tray.setToolTip(tooltipFor(state))
}

function runTrayAction(action: 'show' | 'check' | 'quit'): void {
  if (action === 'quit') {
    quitting = true
    app.quit()
    return
  }
  showMainWindow()
  if (action === 'check') {
    // 用户主动点：强制刷新，忽略 60 秒缓存
    void ensureUpdater()
      .check(true)
      .catch((error: unknown) => log('tray', 'check update failed', String(error)))
  }
}

/** 直接启动本机应用；失败只记日志（托盘不弹提示） */
async function launchFromTray(state: LocalAppState): Promise<void> {
  try {
    const result = await openApp(state)
    log('tray', 'open', state.id, result.ok ? 'ok' : (result.message ?? 'failed'))
  } catch (error) {
    log('tray', 'open failed', state.id, String(error))
  }
}

/** 更新项：把窗口叫出来并把更新弹窗打开 */
function openUpdateFromTray(): void {
  showMainWindow()
  if (!mainWindow) return
  const send = (): void => mainWindow?.webContents.send('update:open')
  if (mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', send)
  else send()
}

/**
 * 刷新托盘内容：已接入应用 + 今日用量。
 * 任何一步失败都只写日志，保留旧值，绝不影响托盘可用性。
 */
async function refreshTray(): Promise<void> {
  try {
    const report = await detectLocal(true, userDataDir)
    trayApps = report.apps
      .filter((item) => item.installed && item.connected)
      .map((item) => ({ label: item.label, state: item }))
  } catch (error) {
    log('tray', 'detect failed', String(error))
  }

  const result = await loadDashboard()
  if (result.ok && result.data) {
    trayStats = { requests: result.data.todayRequests, cost: result.data.todayCost }
  } else {
    // 未登录 / 网络失败：静默保留上一次的数字
    log('tray', 'stats kept', result.code ?? 'unknown')
  }

  rebuildTrayMenu()
}

function setupTray(): void {
  try {
    tray = new Tray(trayIcon())
    rebuildTrayMenu()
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
  const prefs = await readPrefs(userDataDir)
  const last = prefs.diagnostics
  return {
    version: app.getVersion(),
    platform: process.platform,
    autoStart: autoStartEnabled(),
    logDir: getLogDirectory(),
    device: { id: device.id, short: device.short, createdAt: device.createdAt },
    ...(last ? { lastDiagnostics: { at: last.lastAt, path: last.lastPath } } : {})
  }
}

/** 惰性创建：userDataDir 在 ready 之后才有值 */
function ensureUpdater(): Updater {
  if (updater) return updater
  updater = createUpdater({
    currentVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    downloadDir: join(userDataDir, 'updates'),
    config: UPDATE_CONFIG,
    logger: (line) => log('update', line),
    onAvailable: (result) => {
      pendingUpdate = result
      trayUpdateVersion = result.release?.version ?? ''
      rebuildTrayMenu()
      mainWindow?.webContents.send('update:available', result)
    },
    onProgress: (progress: DownloadProgress) => {
      mainWindow?.webContents.send('update:progress', progress)
    },
    launchInstaller: launchInstaller,
    openExternal: async (url) => {
      await shell.openExternal(url)
    }
  })
  return updater
}

/** 平台相关的安装动作：Windows 起 NSIS 安装器（先退出自身释放文件占用），mac 打开 dmg */
async function launchInstaller(installerPath: string): Promise<InstallResult> {
  if (process.platform === 'win32') {
    try {
      // 不传 /S：让用户看得见安装过程，也能改安装目录
      spawn(installerPath, [], { detached: true, stdio: 'ignore' }).unref()
      log('update', 'installer spawned', installerPath)
      setTimeout(() => app.quit(), 400)
      return { ok: true, message: '安装程序已启动，应用即将退出' }
    } catch (error) {
      return {
        ok: false,
        code: 'install_failed',
        message: errorText('install_failed'),
        detail: error instanceof Error ? error.message : String(error)
      }
    }
  }

  const error = await shell.openPath(installerPath)
  if (error) {
    return { ok: false, code: 'open_failed', message: errorText('open_failed'), detail: error }
  }
  return process.platform === 'darwin'
    ? { ok: true, message: '已打开 dmg，请把 Onekit 拖入「应用程序」完成替换' }
    : { ok: true, message: '已打开安装包' }
}

async function registerIpc(): Promise<void> {
  /** 所有 IPC 都从这里注册：失败结果统一映射文案，原始 code 只落日志 */
  const handle = createIpcRegistrar((line) => log('ipc', line))

  ipcMain.on('win:minimize', () => mainWindow?.minimize())
  ipcMain.on('win:maximize', () => {
    if (!mainWindow) return
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  })
  ipcMain.on('win:close', () => mainWindow?.close())

  /** 后台补一次完整探测（单飞），完成后把结果推给界面；不阻塞任何交互 */
  const refreshDetection = (): Promise<void> => {
    if (detecting) return detecting
    detecting = (async () => {
      const report = await detectLocal(false, userDataDir)
      log('ipc', 'local:detect', `phase=full bg ${report.durationMs}ms`)
      mainWindow?.webContents.send('local:detect:update', report)
    })()
      .catch((error: unknown) => log('ipc', 'local:detect', 'bg failed', String(error)))
      .finally(() => {
        detecting = undefined
      }) as Promise<void>
    return detecting
  }

  /**
   * 本机探测：首屏只等 fast（吃上次清单快照，百毫秒级），
   * 快照过期就顺手在后台补一次 full，回来后用事件推给渲染层。
   * 带 force 的是用户点「重新检测」，老老实实等完整结果。
   */
  handle('local:detect', async (_event, force?: boolean) => {
    if (force) {
      const report = await detectLocal(true, userDataDir)
      log('ipc', 'local:detect', `phase=full force ${report.durationMs}ms`)
      return report
    }
    const fast = await detectLocalFast(userDataDir)
    log('ipc', 'local:detect', `phase=fast ${fast.durationMs}ms stale=${fast.stale}`)
    if (fast.stale) void refreshDetection()
    return fast
  })

  /**
   * 打开前统一检测：已写入密钥就直接打开；没写入则先让界面确认，确认后带
   * { provision: true } 再调一次，写入成功才启动应用。
   *
   * 这是唯一会自动写配置的入口（登录/启动不再静默写入），
   * 因此「用户点确认」就是写入授权本身。
   */
  handle('local:open', async (_event, id: LocalTargetId, options?: { provision?: boolean }) => {
    const report = await detectLocal(false, userDataDir)
    const state = report.apps.find((item) => item.id === id)
    if (!state) return { ok: false, code: 'app_not_found' }

    if (options?.provision) {
      const gateway = await readGateway(userDataDir)
      const token = await readApiKey(userDataDir, secretCipher)
      if (!token || !gateway.baseUrl) {
        const code = token ? 'missing_settings' : 'no_key'
        log('ipc', 'local:open', id, `provision skipped ${code}`)
        return { ok: false, code, message: errorText(code) }
      }
      // 选了偏好就完全由偏好决定（包括决定不写）；没选才沿用全局默认模型
      const prefs = await readPrefs(userDataDir)
      const catalog = await modelClient.fetchCatalog().catch(() => null)
      const plan = planModelFor({ prefs, targetId: id, currentModel: state.model, catalog })
      const model = prefs.modelPreference ? plan.model : (gateway.model || undefined)
      const at = new Date().toISOString()
      const written = await writeAccess(
        { targetId: id, baseUrl: gateway.baseUrl, token, ...(model ? { model } : {}) },
        { userDataDir }
      )
      if (!written.ok) {
        log('ipc', 'local:open', id, `provision failed ${written.code ?? '-'}`)
        await appendModelPrefLog(userDataDir, {
          at,
          event: 'write_failed',
          target: id,
          ...(plan.preference ? { preference: plan.preference } : {}),
          ...(model ? { model } : {}),
          code: written.code ?? 'write_failed'
        })
        return { ok: false, code: written.code, message: written.message }
      }
      if (model) await recordModelWrite(userDataDir, id, model, at)
      await appendModelPrefLog(userDataDir, {
        at,
        event: 'write_ok',
        target: id,
        ...(plan.preference ? { preference: plan.preference } : {}),
        ...(model ? { model } : {})
      })
      log('ipc', 'local:open', id, `provision ok${model ? ` model=${model}` : ''}`)
    } else if (state.installed && !SELF_MANAGED_TARGETS.includes(id)) {
      const access = await readAccess(id, { userDataDir })
      if (!access.configured) {
        const gateway = await readGateway(userDataDir)
        const token = await readApiKey(userDataDir, secretCipher)
        // 没有可写的密钥/地址时照常打开，只提示用户去设置里填，不在打开动作里拦死
        if (token && gateway.baseUrl) {
          const prefs = await readPrefs(userDataDir)
          const catalog = await modelClient.fetchCatalog().catch(() => null)
          // 确认弹窗要说清「模型也会被改」，否则用户不知道点下去动了什么
          const plan = planModelFor({
            prefs,
            targetId: id,
            currentModel: state.model,
            catalog
          })
          const plannedModel = prefs.modelPreference ? plan.model : (gateway.model || undefined)
          log('ipc', 'local:open', id, 'needs_provision')
          return {
            ok: false,
            code: 'needs_provision',
            label: state.label,
            message: `要把平台密钥写入 ${state.label} 吗？`,
            ...(plannedModel
              ? { model: plannedModel, ...(plan.preference ? { preference: plan.preference } : {}) }
              : {})
          }
        }
      }
    }

    const result = await openApp(state)
    log('ipc', 'local:open', id, result.ok ? 'ok' : (result.message ?? 'failed'))
    return result
  })

  /** 重启应用：结束进程后按原方式启动，让新写的配置生效 */
  handle('local:restart', async (_event, id: LocalTargetId) => {
    const report = await detectLocal(false, userDataDir)
    const state = report.apps.find((item) => item.id === id)
    if (!state) return { ok: false, code: 'app_not_found' }
    const result = await restartApp(state)
    log('ipc', 'local:restart', id, result.ok ? 'ok' : (result.message ?? 'failed'))
    return result
  })

  handle('local:access', async (_event, id: LocalTargetId) =>
    readAccess(id, { userDataDir })
  )

  handle(
    'local:access:write',
    async (_event, payload: { targetId: LocalTargetId; baseUrl: string; token: string; model?: string }) => {
      // 表单留空时沿用本地保管的密钥，避免每次接入都要重新粘贴
      const token = payload.token?.trim() || (await readApiKey(userDataDir, secretCipher)) || ''
      const result = await writeAccess({ ...payload, token }, { userDataDir })
      log('ipc', 'local:access:write', payload.targetId, result.ok ? 'ok' : (result.message ?? 'failed'))
      if (result.ok) {
        // 填了密钥就同步进本地保管，后续探活与其它应用都能复用
        if (payload.token?.trim()) await writeApiKey(userDataDir, secretCipher, payload.token)
        // 顺手把这次填的地址/模型记成全局默认，下次接入直接预填
        await writeGateway(userDataDir, { baseUrl: payload.baseUrl, model: payload.model })
      }
      return result
    }
  )

  /**
   * 一键把平台下发的地址与主 Key 写进本机已安装的应用。
   * 幂等：已接入的默认跳过，force 才重写。
   */
  handle(
    'local:auto-provision',
    async (_event, options?: { only?: LocalTargetId; force?: boolean }) =>
      runAutoProvision(options ?? {})
  )

  handle('local:probe', async (_event, payload: { baseUrl: string; token: string }) => {
    const token = payload.token?.trim() || (await readApiKey(userDataDir, secretCipher)) || ''
    if (!token) return { ok: false, code: 'no_key' }
    const result = await probeGateway({ baseUrl: payload.baseUrl, token })
    log('ipc', 'local:probe', result.code ?? '-', String(result.latencyMs ?? ''), `target=${result.target ?? '-'}`)
    return result
  })

  handle('gateway:models', async (_event, payload: { baseUrl: string; token: string }) => {
    const token = payload.token?.trim() || (await readApiKey(userDataDir, secretCipher)) || ''
    if (!token) {
      return { ok: false, code: 'no_key', models: [] }
    }
    const result = await fetchModels({ baseUrl: payload.baseUrl, token })
    log(
      'ipc',
      'gateway:models',
      result.ok ? `${result.models.length} models` : (result.code ?? 'failed'),
      `target=${result.target ?? '-'}`
    )
    return result
  })

  handle('local:installer', async (_event, id: LocalTargetId, force?: boolean) =>
    installerInfo(id, Boolean(force))
  )

  handle('local:install', async (_event, id: LocalTargetId) => {
    const startedAt = Date.now()
    let lastBytes = 0
    const result = await installApp(id, {
      downloadDir: join(userDataDir, 'downloads'),
      onProgress: (progress) => {
        if (progress.total > 0) lastBytes = progress.total
        mainWindow?.webContents.send('app:install-progress', progress)
      }
    })
    log('ipc', 'local:install', id, result.ok ? 'ok' : (result.message ?? 'failed'))
    // 结果落本地：平台上报接口就绪前，这是「装不上卡在哪一步」的唯一数据源
    void appendInstallLog(userDataDir, {
      at: new Date().toISOString(),
      app: id,
      phase: result.ok ? 'done' : 'error',
      result: result.ok ? 'ok' : 'failed',
      ...(result.code ? { code: result.code } : {}),
      ...(lastBytes > 0 ? { bytes: lastBytes } : {}),
      durationMs: Date.now() - startedAt
    })
    // 装完不静默写配置：打开前的统一检测会在用户确认后写入（见 local:open）
    if (result.ok) {
      invalidateInventoryCache()
      // 立刻完整探测一次：把真实安装位置与版本写进提示表，之后的检测不用再重新扫
      void detectLocal(false, userDataDir).catch(() => undefined)
    }
    return result
  })

  handle('local:uninstall', async (_event, id: LocalTargetId) => {
    const report = await detectLocal(false, userDataDir)
    const state = report.apps.find((item) => item.id === id)
    if (!state?.installed) {
      return { ok: false, code: 'app_not_installed', message: errorText('app_not_installed') }
    }
    const result = await uninstallApp({
      id,
      label: state.label,
      installSource: state.installSource,
      // mac 上靠它定位要移进废纸篓的 .app
      binaryPath: state.binaryPath ?? state.launchId
    })
    log('ipc', 'local:uninstall', id, result.ok ? 'ok' : (result.message ?? 'failed'))
    if (result.ok) forgetInstallHint(userDataDir, id)
    return result
  })

  handle('gateway:get', async () => gatewaySettings(userDataDir, secretCipher))

  handle(
    'gateway:save',
    async (_event, payload: { baseUrl?: string; model?: string; token?: string; clearKey?: boolean }) => {
      if (payload.token) await writeApiKey(userDataDir, secretCipher, payload.token)
      if (payload.clearKey) await clearApiKey(userDataDir)
      await writeGateway(userDataDir, { baseUrl: payload.baseUrl, model: payload.model })
      log('ipc', 'gateway:save', payload.baseUrl ?? '-', payload.token ? 'key-updated' : 'key-kept')
      return gatewaySettings(userDataDir, secretCipher)
    }
  )

  handle('update:check', async (_event, force?: boolean): Promise<UpdateCheckResult> => {
    const result = await ensureUpdater().check(Boolean(force))
    pendingUpdate = result.hasUpdate ? result : null
    log(
      'ipc',
      'update:check',
      result.ok ? `${result.current} -> ${result.release?.version ?? '-'}` : (result.code ?? 'failed')
    )
    return result
  })

  handle('update:last', async (): Promise<UpdateCheckResult | null> => {
    return pendingUpdate ?? ensureUpdater().lastResult()
  })

  handle('update:download', async () => {
    const result = await ensureUpdater().download()
    log('ipc', 'update:download', result.ok ? (result.path ?? 'ok') : (result.message ?? 'failed'))
    return result
  })

  handle('update:install', async () => {
    const result = await ensureUpdater().install()
    log('ipc', 'update:install', result.ok ? 'ok' : (result.message ?? 'failed'))
    return result
  })

  handle('update:open-page', async () => {
    await ensureUpdater().openPage()
    return { ok: true }
  })

  handle('app:settings', async () => buildSettings())

  /** 刚更新过时返回 { from, to }，其余时候为 null；界面只据此决定弹不弹 */
  handle('changelog:pending', async () => pendingWhatsNew)

  /** 用户看过（或主动关掉）本次更新内容：记下版本，下次启动不再弹 */
  handle('changelog:seen', async () => {
    await setLastSeenVersion(userDataDir, app.getVersion())
    pendingWhatsNew = null
    log('changelog', 'seen', app.getVersion())
    return { ok: true }
  })

  /** 外观：读回用户偏好 + 当前实际生效主题 */
  handle('appearance:get', async (): Promise<AppearanceSnapshot> => {
    const prefs = await readPrefs(userDataDir)
    return { preference: prefs.theme, resolved: currentTheme() }
  })

  /**
   * 切换外观：落盘 + 改 themeSource。
   * themeSource 是 Electron 的唯一开关：渲染进程的 prefers-color-scheme、
   * 原生控件和窗口装饰都会跟着变，界面不需要再自己判断系统。
   */
  handle(
    'appearance:set',
    async (_event, preference: ThemePreference): Promise<AppearanceSnapshot> => {
      if (!isThemePreference(preference)) {
        return { preference: nativeTheme.themeSource, resolved: currentTheme() }
      }
      await setTheme(userDataDir, preference)
      nativeTheme.themeSource = preference
      syncWindowTheme()
      log('appearance', 'set', preference, currentTheme())
      return { preference, resolved: currentTheme() }
    }
  )

  // modelClient 在模块作用域创建（runAutoProvision 也要用它取目录），这里直接用同一实例
  handle('api:models', async (): Promise<ModelCatalogResult> => {
    try {
      const catalog = await modelClient.fetchCatalog()
      log('ipc', 'api:models', `${catalog.models.length} models`)
      return { ok: true, catalog }
    } catch (error) {
      const apiError = error instanceof ApiError ? error : undefined
      log('ipc', 'api:models', 'failed', apiError?.code ?? String(error))
      if (apiError) log('ipc', 'api:models', 'detail', apiError.message)
      return { ok: false, code: apiError?.code ?? 'unknown' }
    }
  })

  handle('app:autostart:set', async (_event, enabled: boolean) => {
    setAutoStart(enabled)
    return autoStartEnabled()
  })

  handle('app:open-logs', async () => {
    const dir = getLogDirectory()
    const error = await shell.openPath(dir)
    log('ipc', 'app:open-logs', dir, error || 'ok')
    return error ? { ok: false, code: 'open_failed' } : { ok: true }
  })

  /**
   * 导出诊断包 —— 第一步：组装并预览，不落盘。
   *
   * 为什么拆成两步：用户有权在文件离开本机之前知道「包里有什么」。
   * 预览把包内清单与字节数摆到界面上，确认后才弹保存框。
   *
   * 组装结果缓存在内存里供第二步复用：重新组装会重读日志目录，
   * 期间日志继续增长，预览看到的和实际保存的就不是同一个包了。
   */
  let pendingBundle: { bundle: Awaited<ReturnType<typeof buildDiagnosticsBundle>>; at: number } | null =
    null

  handle(
    'app:diagnostics:preview',
    async (
      _event,
      payload: { note?: string } = {}
    ): Promise<{
      ok: boolean
      code?: string
      fileName?: string
      included?: string[]
      warnings?: string[]
      bytes?: number
    }> => {
      try {
        const device = await getOrCreateDeviceId(userDataDir)
        const [report, gateway, backups] = await Promise.all([
          detectLocalFast(userDataDir).catch(() => null),
          gatewaySettings(userDataDir, secretCipher).catch(() => null),
          (async (): Promise<BackupSummary[]> => {
            const layout = layoutFor(userDataDir)
            const entries = await readManifest(layout.manifestPath).catch(() => [])
            return entries.map((entry) => ({
              backupId: entry.backupId,
              targetId: entry.targetId as LocalTargetId,
              createdAt: entry.createdAt,
              sourcePath: entry.sourcePath,
              created: entry.created
            }))
          })()
        ])

        const bundle = await buildDiagnosticsBundle({
          appVersion: app.getVersion(),
          platform: process.platform,
          arch: process.arch,
          deviceId: device.id,
          userDataDir,
          logDir: getLogDirectory(),
          report,
          gateway,
          backups,
          note: payload.note
        })
        pendingBundle = { bundle, at: Date.now() }

        log(
          'ipc',
          'app:diagnostics:preview',
          `${bundle.bytes}B`,
          `${bundle.included.length} files`,
          bundle.warnings.length ? `warnings=${bundle.warnings.join(';')}` : 'clean'
        )
        return {
          ok: true,
          fileName: bundle.fileName,
          included: bundle.included,
          warnings: bundle.warnings,
          bytes: bundle.bytes
        }
      } catch (error) {
        log(
          'ipc',
          'app:diagnostics:preview',
          'failed',
          error instanceof Error ? error.message : String(error)
        )
        return { ok: false, code: 'write_failed' }
      }
    }
  )

  /**
   * 导出诊断包 —— 第二步：用户确认后弹保存框并落盘。
   *
   * 复用预览时组装好的包；没有预览就直接保存（例如旧界面或预览超时），
   * 此时现场组装一份，行为与旧版一致。取消保存不算失败。
   */
  handle(
    'app:export-diagnostics',
    async (
      _event,
      payload: { note?: string } = {}
    ): Promise<{
      ok: boolean
      cancelled?: boolean
      code?: string
      path?: string
      fileName?: string
      included?: string[]
      warnings?: string[]
      bytes?: number
    }> => {
      try {
        // 超过 5 分钟的预览视为过期：用户可能改了配置或日志已滚动，重新组装更准
        const cached =
          pendingBundle && Date.now() - pendingBundle.at < 5 * 60_000 ? pendingBundle.bundle : null

        let bundle = cached
        if (!bundle) {
          const device = await getOrCreateDeviceId(userDataDir)
          const [report, gateway, backups] = await Promise.all([
            detectLocalFast(userDataDir).catch(() => null),
            gatewaySettings(userDataDir, secretCipher).catch(() => null),
            (async (): Promise<BackupSummary[]> => {
              const layout = layoutFor(userDataDir)
              const entries = await readManifest(layout.manifestPath).catch(() => [])
              return entries.map((entry) => ({
                backupId: entry.backupId,
                targetId: entry.targetId as LocalTargetId,
                createdAt: entry.createdAt,
                sourcePath: entry.sourcePath,
                created: entry.created
              }))
            })()
          ])
          bundle = await buildDiagnosticsBundle({
            appVersion: app.getVersion(),
            platform: process.platform,
            arch: process.arch,
            deviceId: device.id,
            userDataDir,
            logDir: getLogDirectory(),
            report,
            gateway,
            backups,
            note: payload.note
          })
        }
        pendingBundle = null

        const target = await dialog.showSaveDialog({
          title: '保存诊断包',
          defaultPath: join(app.getPath('downloads'), bundle.fileName),
          filters: [{ name: 'Zip 压缩包', extensions: ['zip'] }]
        })
        if (target.canceled || !target.filePath) {
          log('ipc', 'app:export-diagnostics', 'cancelled')
          return { ok: false, cancelled: true }
        }

        await writeFile(target.filePath, bundle.file)
        await setDiagnosticsExport(userDataDir, new Date().toISOString(), target.filePath)
        log(
          'ipc',
          'app:export-diagnostics',
          'ok',
          `${bundle.bytes}B`,
          `${bundle.included.length} files`,
          bundle.warnings.length ? `warnings=${bundle.warnings.join(';')}` : 'clean'
        )
        return {
          ok: true,
          path: target.filePath,
          fileName: bundle.fileName,
          included: bundle.included,
          warnings: bundle.warnings,
          bytes: bundle.bytes
        }
      } catch (error) {
        log(
          'ipc',
          'app:export-diagnostics',
          'failed',
          error instanceof Error ? error.message : String(error)
        )
        return { ok: false, code: 'write_failed' }
      }
    }
  )

  /** 卸载 Onekit 前先给渲染层看要还原哪些目标 */
  handle('app:uninstall:plan', async () => planUninstall(userDataDir))

  /** 卸载 Onekit：还原配置 → 校验 → 清密钥 → 拉起卸载器 → 自身退出 */
  handle('app:uninstall', async () => {
    const result = await uninstallCpilot({ userDataDir })
    log('ipc', 'app:uninstall', result.ok ? 'ok' : (result.message ?? 'failed'), result.reverted.join(','))
    if (result.ok) {
      // 先让卸载器拿到文件句柄，再退出自身，避免自删失败
      setTimeout(() => {
        quitting = true
        app.quit()
      }, 800)
    }
    return result
  })

  /** 只允许 http(s)，避免被当成任意协议处理器 */
  handle('app:open-url', async (_event, url: string) => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, code: 'unsupported_url' }
      }
      await shell.openExternal(parsed.toString())
      return { ok: true }
    } catch (error) {
      log('ipc', 'app:open-url', 'failed', error instanceof Error ? error.message : String(error))
      return { ok: false, code: 'open_failed' }
    }
  })

  ipcMain.on('app:quit', () => {
    quitting = true
    app.quit()
  })

  handle('api:dashboard', async (_event, payload: { sourceApp?: string } = {}) =>
    loadDashboard(payload)
  )

  /**
   * 请求明细分页：概览「查看全部」用。
   *
   * 与 api:dashboard 共用同一套登录态与错误收敛，避免两处口径分叉；
   * 时间窗口由 days 参数决定，不复用概览的 30 天固定窗。
   */
  handle(
    'api:logs',
    async (_event, payload: RequestLogQuery = {}): Promise<RequestLogPage> => {
      const access = await currentAccessToken()
      if (!access.ok) return failedLogPage(access.code)

      const query = normalizeQuery(payload)
      const to = new Date()
      const from = new Date(to.getTime() - (query.days - 1) * 86_400_000)
      const client = { baseUrl: API_BASE, logger: httpLog }
      try {
        const page = await fetchUsageLogs(client, access.token, {
          from: from.toISOString(),
          to: to.toISOString(),
          limit: query.limit,
          offset: query.offset,
          ...(query.sourceApp ? { sourceApp: query.sourceApp } : {}),
          ...(query.model ? { model: query.model } : {}),
          ...(query.status ? { status: query.status } : {})
        })
        log('ipc', 'api:logs', 'ok', `${page.items.length}/${page.total}`)
        return buildLogPage(page, { offset: query.offset, limit: query.limit })
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await clearAuth(userDataDir)
          log('ipc', 'api:logs', 'failed', error.code)
          return failedLogPage('session_expired')
        }
        const apiError = error instanceof ApiError ? error : undefined
        log('ipc', 'api:logs', 'failed', apiError?.code ?? String(error))
        return failedLogPage(apiError?.code ?? 'unknown')
      }
    }
  )

  /**
   * 模型筛选的选项：`usage?groupBy=model` 的 series，与概览「模型消耗分布」同一口径。
   *
   * 只跟随 sourceApp：按应用筛过之后，再列出别的应用用过的模型，选了就是空表。
   * 不跟随 model / status —— 否则选完模型，下拉里就只剩这一个选项，改不回去了。
   */
  handle(
    'api:log-models',
    async (_event, payload: { sourceApp?: string; days?: number } = {}): Promise<RequestLogModelOptions> => {
      const access = await currentAccessToken()
      if (!access.ok) return { ok: false, code: access.code, options: [] }

      const query = normalizeQuery({ days: payload.days, sourceApp: payload.sourceApp })
      const to = new Date()
      const from = new Date(to.getTime() - (query.days - 1) * 86_400_000)
      const client = { baseUrl: API_BASE, logger: httpLog }
      try {
        const report = await fetchUsage(client, access.token, {
          from: from.toISOString(),
          to: to.toISOString(),
          bucket: 'day',
          groupBy: 'model',
          ...(query.sourceApp ? { sourceApp: query.sourceApp } : {})
        })
        const options = buildModelOptions(report)
        log('ipc', 'api:log-models', 'ok', `${options.length} models`)
        return { ok: true, options }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await clearAuth(userDataDir)
          log('ipc', 'api:log-models', 'failed', error.code)
          return { ok: false, code: 'session_expired', options: [] }
        }
        const apiError = error instanceof ApiError ? error : undefined
        log('ipc', 'api:log-models', 'failed', apiError?.code ?? String(error))
        return { ok: false, code: apiError?.code ?? 'unknown', options: [] }
      }
    }
  )

  /** 提醒只关心三个数，不必把整页明细带进通知逻辑 */
  const loadAlertSnapshot = async (): Promise<AlertSnapshot | null> => {
    const result = await loadDashboard()
    if (!result.ok || !result.data) return null
    return {
      balance: result.data.balance,
      monthCost: result.data.monthCost,
      monthDaysLeft: result.data.monthDaysLeft
    }
  }

  const runAlerts = async (): Promise<void> => {
    const alert = await runAlertCheck({
      now: () => new Date(),
      read: async () => alertPrefs(await readPrefs(userDataDir)),
      write: async (log) => {
        await writeAlertLog(userDataDir, log)
      },
      load: loadAlertSnapshot,
      notify: showAlertNotification,
      logger: (line) => log('alerts', line)
    })
    if (alert) log('alerts', 'alerted', alert.kind)
  }
  alertRunner = runAlerts

  /**
   * 首启向导：走完一次就不再进。
   *
   * 读 `wizardDoneAt` 而不是 `checklistDoneAt`：后者是概览三步清单的标记，
   * 清单是自动完成的，老用户升级上来时它早就写过了，共用会让向导永远不出现。
   */
  handle('onboarding:get', async () => {
    const prefs = await readPrefs(userDataDir)
    if (prefs.wizardDoneAt) return { done: true }
    /*
     * 升级迁移：0.2.0–0.2.2 的向导不记自己的标记，只在「你主要用 AI 做什么」那一屏
     * 写一条 source=onboarding 的偏好。这条记录就是「他走过向导」的硬证据，
     * 补上标记，免得给已经走过的人再看一遍。
     * 没有这条记录的（比如从 CPilot 升上来、偏好由配置推断）才重新走一次向导。
     */
    if (prefs.modelPreference?.source === 'onboarding') {
      const at = new Date().toISOString()
      await setWizardDone(userDataDir, at)
      log('onboarding', 'wizard done (migrated)', at)
      return { done: true }
    }
    return { done: false }
  })

  handle('onboarding:complete', async () => {
    const at = new Date().toISOString()
    await setWizardDone(userDataDir, at)
    log('onboarding', 'wizard done', at)
    return { done: true }
  })

  /** 概览三步清单：与向导分开，各自记各自的完成时间 */
  handle('checklist:get', async () => {
    const prefs = await readPrefs(userDataDir)
    return { done: Boolean(prefs.checklistDoneAt) }
  })

  handle('checklist:complete', async () => {
    const at = new Date().toISOString()
    await setChecklistDone(userDataDir, at)
    log('onboarding', 'checklist done', at)
    return { done: true }
  })

  handle('alerts:get', async () => ({
    enabled: alertPrefs(await readPrefs(userDataDir)).enabled
  }))

  handle('alerts:set-enabled', async (_event, enabled: boolean) => {
    const prefs = await setAlertsEnabled(userDataDir, Boolean(enabled))
    const next = alertPrefs(prefs).enabled
    log('alerts', 'enabled', next)
    return { enabled: next }
  })

  handle('auth:status', async () => {
    const auth = await readAuth(userDataDir, secretCipher)
    return {
      loggedIn: Boolean(auth),
      expiresAt: auth?.expiresAt ?? null,
      needsRefresh: auth ? isExpiringSoon(auth) : false
    }
  })

  /**
   * 登录后自动签发并保存主 Key（首次 reveal 会由平台生成）。
   * 失败不影响登录本身：只记日志，用户仍可手动填密钥。
   *
   * 日志只记「命中了哪个字段」与「响应里有哪些键名」，从不写密钥本身：
   * docs/08 把 reveal 的返回字段记成 `key`，但从未用真实账号核对过，
   * 这里记下 field/keys 就是为了把这件事收口。
   */
  const provisionApiKey = async (
    token: string,
    force = false
  ): Promise<{ ok: boolean; hint?: string; changed?: boolean }> => {
    try {
      const status = await vaultStatus(userDataDir, secretCipher)
      if (status.configured && !force) return { ok: true, hint: status.hint }
      const before = status.hint
      const result = await revealApiKey({ baseUrl: API_BASE, logger: httpLog }, token)
      if (!result.key || !result.field) {
        log('ipc', 'auth:provision-key', 'empty', `keys=${result.seen.join(',') || '-'}`)
        return { ok: false }
      }
      const written = await writeApiKey(userDataDir, secretCipher, result.key)
      // 平台大概率返回的还是同一把：把「有没有换」讲清楚，用户才不会以为是客户端没生效
      const changed = before !== written.hint
      log('ipc', 'auth:provision-key', 'ok', `field=${result.field} changed=${changed}`)
      return { ok: true, hint: written.hint, changed }
    } catch (error) {
      log('ipc', 'auth:provision-key', 'failed', error instanceof Error ? error.message : String(error))
      return { ok: false }
    }
  }

  /** 用户资料：平台 /me 优先，失败回退 idToken claims；两者都没有就返回空 */
  handle('auth:profile', async () => {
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
  handle('auth:logout', async () => {
    // 与卸载共用一份还原语义：还原到「接入之前」，接入时新建的文件直接删除
    const { reverted, failed } = await revertForUninstall(userDataDir)

    await clearApiKey(userDataDir)
    await clearAuth(userDataDir)
    log('ipc', 'auth:logout', { reverted, failed })
    // 退出后配置已还原：托盘的应用列表与今日用量都不再成立
    void refreshTray()

    return { ok: true, reverted, failed }
  })

  let cancelLogin: ((result: LoginResult) => void) | null = null
  /**
   * 进行中的授权页地址：浏览器被用户关掉后可以重开同一个 URL
   * （state / nonce 都没变，回调仍然有效），不必重新发起一轮流程。
   */
  let pendingAuthUrl: string | null = null

  /**
   * 起一轮登录：先建本地回调 server，**监听成功之后**才登记 cancelLogin 并打开浏览器。
   *
   * 顺序是关键：之前先登记再 listen，端口被占时直接返回 port_unavailable，
   * 既没 close 掉刚建的 server，也没清 cancelLogin，界面于是永远等不到 auth:result，
   * 用户只能反复点按钮而浏览器再也不弹。
   */
  const startLogin = async (): Promise<LoginResult> => {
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
      clearTimeout(timer)
      cancelLogin = null
      pendingAuthUrl = null
      server?.close()
      // 事件推送同样走统一映射：界面拿到的 message 永远是表里的那句
      mainWindow?.webContents.send('auth:result', withErrorCopy(result))
      log('ipc', 'auth:result', result.ok ? 'ok' : `${result.code ?? 'failed'} ${result.message ?? ''}`)
    }

    /** 回调 server：只负责收 code；state / verifier / nonce 都来自这一轮的闭包 */
    const callbackServer = (): ReturnType<typeof createServer> =>
      createServer((request, response) => {
        const url = new URL(request.url ?? '/', LOGIN_REDIRECT)
        if (url.pathname !== '/callback') {
          response.statusCode = 404
          response.end()
          return
        }

        const parsed = parseCallback(url.toString())
        response.setHeader('content-type', 'text/html; charset=utf-8')

        if (parsed.error) {
          response.end('<h3>登录未完成，请回到 Onekit 重试。</h3>')
          finish({ ok: false, code: parsed.error, message: parsed.errorDescription })
          return
        }
        if (parsed.state !== state) {
          response.end('<h3>状态校验失败，请回到 Onekit 重新登录。</h3>')
          finish({ ok: false, code: 'state_mismatch', message: 'state 与请求不一致' })
          return
        }
        if (!parsed.code) {
          response.end('<h3>缺少授权码。</h3>')
          finish({ ok: false, code: 'missing_code', message: '回调缺少授权码' })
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
            // nonce 对不上说明这份 id_token 不是回应本次授权请求，不能落盘当登录态
            if (!nonceMatches(tokens.idToken, nonce)) {
              response.end('<h3>登录校验失败，请回到 Onekit 重新登录。</h3>')
              finish({ ok: false, code: 'state_mismatch', message: 'id_token 的 nonce 与请求不一致' })
              return
            }
            await writeAuth(userDataDir, secretCipher, {
              ...tokens,
              issuer: SSO_ISSUER,
              clientId: SSO_CLIENT_ID
            })
            const provisioned = (await provisionApiKey(tokens.accessToken)).ok
            response.end('<h3>登录成功，可以关闭此页面回到 Onekit。</h3>')
            finish({ ok: true })
            // 只把密钥存进本地 vault；写进应用配置要等用户在「打开」时确认
            log('ipc', 'auth:login', provisioned ? 'key signed in' : 'no key yet')
          })
          .catch((error: unknown) => {
            response.end('<h3>换取令牌失败，请回到 Onekit 查看提示。</h3>')
            finish({ ok: false, code: 'token_exchange_failed', message: String(error) })
          })
      })

    /**
     * 端口固定（Keycloak 的 redirect_uri 白名单按端口匹配），所以不换端口，
     * 只做一次 300ms 后的重试：覆盖「上一轮流程刚关闭、端口尚未释放」这种自己造成的瞬时占用。
     */
    const listenOnce = (candidate: ReturnType<typeof createServer>): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        candidate.once('error', () => resolve(false))
        candidate.listen(LOGIN_PORT, '127.0.0.1', () => resolve(true))
      })

    let listening = false
    for (let attempt = 0; attempt < 2 && !listening; attempt += 1) {
      const candidate = callbackServer()
      server = candidate
      listening = await listenOnce(candidate)
      if (!listening) {
        // 监听失败的那个 server 必须关掉：泄漏的句柄会让后续每一轮都占着端口
        candidate.close()
        server = undefined
        // 上一轮流程刚关闭时端口可能还没释放：等一小会儿再试一次
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300))
      }
    }


    timer = setTimeout(() => {
      // redirect_uri 白名单这类平台侧配置只进日志，不摆在界面上
      log('ipc', 'auth:start', 'timeout', 'redirect_uri not whitelisted?', LOGIN_REDIRECT)
      finish({ ok: false, code: 'login_timeout' })
    }, 90_000)

    cancelLogin = finish
    pendingAuthUrl = authUrl

    void shell.openExternal(authUrl)
    // 立即返回，结果通过 auth:result 事件回推，避免界面卡在「正在唤起浏览器」
    return { ok: true, pending: true }
  }

  handle('auth:start', async () => {
    if (cancelLogin) return { ok: false, code: 'already_pending' }
    return startLogin()
  })

  /** 浏览器被关掉后重开：有进行中的流程就重开同一个授权页，没有就起一轮新的 */
  handle('auth:reopen', async () => {
    if (pendingAuthUrl) {
      await shell.openExternal(pendingAuthUrl)
      return { ok: true, pending: true }
    }
    return startLogin()
  })

  handle('auth:cancel', async () => {
    cancelLogin?.({ ok: false, code: 'login_cancelled' })
    return { ok: true }
  })

  handle('vault:status', async (): Promise<VaultStatus> =>
    vaultStatus(userDataDir, secretCipher)
  )

  /**
   * 从平台取主 Key 写入 vault。
   * - 默认：vault 已有密钥就跳过（老用户补签、首次登录后自动调用）
   * - force：忽略本地已有密钥重新取一次，用于「明明有登录态但密钥不对」的排查
   */
  handle(
    'auth:provision-key',
    async (
      _event,
      options?: { force?: boolean }
    ): Promise<{ ok: boolean; code?: string; hint?: string; changed?: boolean }> => {
      const access = await currentAccessToken()
      if (!access.ok) return { ok: false, code: 'auth_required' }
      const result = await provisionApiKey(access.token, options?.force === true)
      return result.ok
        ? { ok: true, hint: result.hint, changed: result.changed }
        : { ok: false, code: 'key_unavailable' }
    }
  )

  /**
   * 轮换主 Key：旧 Key 立即失效 → 写 vault → 重写所有已安装应用 → 报告需重启的应用。
   *
   * 危险操作：平台限流 10 次/分钟，且旧 Key 一失效各应用立刻断掉。
   * 界面必须二次确认；这里再挡一次「短时间内重复调用」，
   * 避免用户连点把配额打满、也让状态不至于在半途被第二次调用打乱。
   */
  let rotatingAt = 0
  handle(
    'auth:rotate-key',
    async (): Promise<RotateOutcome> => {
      const now = Date.now()
      const sinceLast = now - rotatingAt
      if (rotatingAt > 0 && sinceLast < 5000) {
        log('ipc', 'auth:rotate-key', 'throttled', `${sinceLast}ms`)
        return {
          ok: false,
          code: 'rate_limited',
          message: '刚刚已经轮换过，请稍等几秒再试'
        }
      }
      rotatingAt = now

      const outcome = await rotatePrimaryKey({
        userDataDir,
        cipher: secretCipher,
        client: { baseUrl: API_BASE, logger: httpLog },
        currentToken: async () => {
          const access = await currentAccessToken()
          return access.ok
            ? { ok: true, token: access.token }
            : { ok: false, code: access.code }
        },
        provision: (dir, cipher, options) => autoProvisionInstalled(dir, cipher, options)
      })

      log(
        'ipc',
        'auth:rotate-key',
        outcome.ok ? 'ok' : `failed:${outcome.code ?? '-'}`,
        `hint=${outcome.hint ?? '-'}`,
        `applied=${outcome.applied?.length ?? 0}`,
        `restart=${outcome.needsRestart?.join(',') || '-'}`,
        outcome.keyLost ? 'KEY_LOST' : ''
      )
      // 密钥换了：托盘与应用列表的可用状态都变了，刷新一次
      if (outcome.ok) {
        void refreshTray()
        void refreshDetection()
      }
      return outcome
    }
  )

  handle('vault:set', async (_event, key: string) => {    try {
      const status = await writeApiKey(userDataDir, secretCipher, key)
      log('ipc', 'vault:set', 'ok', `hint=${status.hint ?? ''}`)
      return { ok: true, status }
    } catch (error) {
      log('ipc', 'vault:set', 'failed', error instanceof Error ? error.message : String(error))
      return { ok: false, code: 'vault_write_failed' }
    }
  })

  handle('vault:clear', async () => {
    await clearApiKey(userDataDir)
    log('ipc', 'vault:clear')
    return { ok: true }
  })

  handle('local:device', async () => {
    const device = await getOrCreateDeviceId(userDataDir)
    return { id: device.id, short: device.short, createdAt: device.createdAt }
  })

  handle('local:backups', async (): Promise<BackupSummary[]> => {
    const layout = layoutFor(userDataDir)
    const entries = await readManifest(layout.manifestPath)
    return entries.map((entry) => ({
      backupId: entry.backupId,
      targetId: entry.targetId as LocalTargetId,
      createdAt: entry.createdAt,
      sourcePath: entry.sourcePath,
      created: entry.created
    }))
  })

  handle('prefs:read', async (): Promise<PrefsSnapshot> => prefsSnapshot(await readPrefs(userDataDir)))

  handle(
    'prefs:set-option',
    async (_event, payload: { appId: string; optionId: string; value: boolean }) => {
      const prefs = await setOption(userDataDir, payload.appId, payload.optionId, payload.value)
      log('ipc', 'prefs:set-option', payload.appId, payload.optionId, payload.value)
      return prefsSnapshot(prefs)
    }
  )

  handle(
    'prefs:set-disabled',
    async (_event, payload: { appId: string; disabled: boolean }) => {
      const prefs = await setDisabled(userDataDir, payload.appId, payload.disabled)
      log('ipc', 'prefs:set-disabled', payload.appId, payload.disabled)
      return prefsSnapshot(prefs)
    }
  )

  /** 用途偏好：向导与设置页共用；写入路径随后按它解析模型 */
  handle(
    'prefs:set-model-preference',
    async (_event, payload: { id: ModelPreferenceId; source: 'onboarding' | 'settings' }) => {
      if (!isModelPreferenceId(payload?.id)) {
        log('ipc', 'prefs:set-model-preference', 'invalid id', String(payload?.id))
        return prefsSnapshot(await readPrefs(userDataDir))
      }
      const source = payload.source === 'onboarding' ? 'onboarding' : 'settings'
      const at = new Date().toISOString()
      const prefs = await setModelPreference(userDataDir, payload.id, source, at)
      await appendModelPrefLog(userDataDir, { at, event: 'chosen', preference: payload.id })
      log('ipc', 'prefs:set-model-preference', payload.id, source)
      return prefsSnapshot(prefs)
    }
  )

  handle('prefs:dismiss-model-preference', async () => {
    const prefs = await dismissModelPreferencePrompt(userDataDir, new Date().toISOString())
    log('ipc', 'prefs:dismiss-model-preference')
    return prefsSnapshot(prefs)
  })

  /** 向导里「看到了 / 稍后设置」：只记事件，不改偏好 */
  handle('prefs:log-model-pref', async (_event, payload: { event: 'exposed' | 'skipped' }) => {
    const event = payload?.event
    if (event !== 'exposed' && event !== 'skipped') return { ok: false }
    await appendModelPrefLog(userDataDir, { at: new Date().toISOString(), event })
    return { ok: true }
  })

  handle('local:revert', async (_event, backupId: string): Promise<RevertOutcome> => {
    const result = await revertBackup({ userDataDir, backupId })
    log('ipc', 'local:revert', result.ok ? 'ok' : (result.failure?.code ?? 'failed'))
    if (result.failure) log('ipc', 'local:revert', 'detail', result.failure.message)
    return {
      ok: result.ok,
      restoredPath: result.restoredPath,
      alreadyRestored: result.alreadyRestored,
      code: result.failure ? normalizeErrorCode(result.failure.code) : undefined
    }
  })
}

/**
 * NSIS 从「设置 → 应用 → 卸载」进来时调用的无窗口分支。
 *
 * 只在删文件之前跑：备份清单与 %APPDATA%\onekit 都还在，能真正还原。
 * 结果写 %TEMP%/onekit-uninstall.log —— 卸载后 userData 目录可能被删，日志得留在外面。
 * 失败也返回，但不能把卸载卡死：NSIS 侧不依赖退出码是否成功。
 */
const CLEANUP_FLAG = '--onekit-cleanup'

async function runUninstallCleanup(): Promise<number> {
  const startedAt = Date.now()
  const lines: string[] = [`cleanup start ${new Date().toISOString()}`]
  let failed = false

  try {
    const dir = app.getPath('userData')
    initLogger(dir)
    const result = await revertForUninstall(dir)
    lines.push(`reverted=${result.reverted.join(',') || '-'} failed=${result.failed.join(',') || '-'}`)
    if (result.failed.length > 0) {
      failed = true
      lines.push('skipped local state clear: revert had failures')
    } else {
      const cleaned = await clearAgentState(dir)
      lines.push(`cleared=${cleaned.removed.join(',') || '-'}`)
    }
  } catch (error) {
    failed = true
    lines.push(`error=${error instanceof Error ? error.message : String(error)}`)
  }

  lines.push(`done in ${Date.now() - startedAt}ms`)
  const text = `${lines.join('\n')}\n`
  try {
    appendFileSync(join(tmpdir(), 'onekit-uninstall.log'), text)
  } catch {
    // 临时目录写不了也不能影响卸载
  }
  log('uninstall', 'system cleanup', lines.join(' | '))
  return failed ? 1 : 0
}

/**
 * 兜底：异步回调里的错误（写流、网络、定时器）不该把界面顶掉。
 *
 * Electron 默认弹「A JavaScript error occurred in the main process」并附原始堆栈，
 * 对用户只是惊吓，对排查也没有额外信息。这里统一记账：
 *   - 写一份到 %TEMP%/onekit-crash.log（同步写，进程随后崩溃也不丢）；
 *   - 同时进常规日志；
 *   - 不退出进程——这类错误通常只影响单个任务，功能自己会走失败分支。
 *
 * 真正的修复仍在源头（下载写流已改 pipeline），这里只保证同类问题不再以弹窗形式出现。
 */
function recordCrash(kind: string, detail: unknown): void {
  const text =
    detail instanceof Error
      ? (detail.stack ?? `${detail.name}: ${detail.message}`)
      : String(detail)
  const line = `[${kind}] ${new Date().toISOString()}\n${text}\n\n`
  log('app', kind, text.split('\n')[0] ?? '')
  try {
    appendFileSync(join(tmpdir(), 'onekit-crash.log'), line)
  } catch {
    // 临时目录也写不进去时只能放弃，不能因为记日志再抛一次
  }
}

process.on('uncaughtException', (error) => recordCrash('uncaughtException', error))
process.on('unhandledRejection', (reason) => recordCrash('unhandledRejection', reason))

migrateLegacyUserData(app.getPath('appData'), (message, detail) => log('app', message, detail))


const cleanupMode = process.argv.includes(CLEANUP_FLAG)
if (cleanupMode) {
  void app.whenReady().then(async () => {
    const code = await runUninstallCleanup()
    app.exit(code)
  })
  // 30 秒硬兜底：任何一步挂住都要让卸载继续
  setTimeout(() => app.exit(1), 30_000).unref()
}

const gotLock = cleanupMode ? false : app.requestSingleInstanceLock()

if (cleanupMode) {
  // 清理分支已接管：不抢单实例锁、不注册 IPC、不创建窗口
} else if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())

  void app.whenReady().then(async () => {
    userDataDir = app.getPath('userData')
    initLogger(userDataDir)
    // 系统清单落盘缓存：冷启动先吃它，避免首屏等 2–3 秒
    setInventoryCacheDir(userDataDir)
    log('app', 'ready', { version: app.getVersion(), userDataDir })

    // 老用户配置里已经有模型：补一条偏好，概览不再催他选（只写偏好，不碰应用配置）
    void (async () => {
      const report = await detectLocalFast(userDataDir)
      await ensureLegacyModelPreference(userDataDir, report)
    })().catch(() => undefined)
    log('app', 'login item', { openAtLogin: autoStartEnabled() })

    // 外观要在建窗口之前定好：窗口底色与首帧都依赖它，否则深色用户会先看到米白一闪
    const prefs = await readPrefs(userDataDir)
    nativeTheme.themeSource = prefs.theme
    log('appearance', 'restored', prefs.theme, currentTheme())

    // 更新后首次启动：弹一次本次更新内容。
    // 从没记录过版本时，只有在「本机已有登录痕迹」的情况下才算升级上来的老用户；
    // 全新安装不弹（刚装完就说「本次更新」很奇怪）。
    const currentVersion = app.getVersion()
    const hasPriorInstall = existsSync(join(userDataDir, 'auth.bin'))
    if (
      shouldAnnounceWhatsNew({
        previous: prefs.lastSeenVersion,
        current: currentVersion,
        hasPriorInstall
      })
    ) {
      pendingWhatsNew = { from: prefs.lastSeenVersion ?? '', to: currentVersion }
      log('changelog', 'whats-new', `${pendingWhatsNew.from || '?'} -> ${currentVersion}`)
    } else if (prefs.lastSeenVersion !== currentVersion) {
      // 首次安装或已确认过：静默对齐，避免下次启动又判成「刚更新」
      await setLastSeenVersion(userDataDir, currentVersion)
    }

    // Windows toast 需要应用标识与安装快捷方式一致（NSIS 里写入的就是这个 appId）
    app.setAppUserModelId('com.onekit.desktop')

    await registerIpc()
    createWindow()
    setupTray()

    // 定时器只负责「之后每隔多久」，首次执行统一交给下面的启动队列
    setInterval(() => void refreshTray(), TRAY_REFRESH_INTERVAL)
    setInterval(() => void alertRunner?.(), ALERT_INTERVAL)

    // 系统主题变化（或上面改了 themeSource）时同步窗口底色；界面侧由 CSS 变量自己响应
    nativeTheme.on('updated', () => syncWindowTheme())

    // 托盘用量 → 余额提醒 → 版本检查；都在界面可交互之后按顺序跑
    // （配置写入不在启动时静默做：打开应用时检测并按用户确认执行）
    queueStartupTasks([
      () => refreshTray(),
      () => alertRunner?.(),
      () => ensureUpdater().startAutoCheck({ initialDelayMs: 0, intervalMs: UPDATE_INTERVAL })
    ])

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
      else showMainWindow()
    })
  })

  app.on('before-quit', () => {
    quitting = true
  })
}
