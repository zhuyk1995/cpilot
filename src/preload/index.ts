import { contextBridge, ipcRenderer } from 'electron'
import type { ModelPreferenceId } from '../shared/model-preset'
import type { DashboardResult, ModelCatalogResult } from '../shared/api'
import type {
  RequestLogModelOptions,
  RequestLogPage,
  RequestLogQuery
} from '../shared/requests'
import type { AppearanceSnapshot, ThemePreference } from '../shared/appearance'
import type { ProfileResult } from '../shared/profile'
import type {
  DownloadProgress,
  DownloadResult,
  InstallResult,
  UpdateCheckResult
} from '../shared/update'
import type {
  AccessSnapshot,
  ModelListResult,
  AccessWriteOutcome,
  AppInstallProgress,
  AppSettings,
  BackupSummary,
  DeviceInfo,
  InstallerInfo,
  InstallOutcome,
  LocalReport,
  LocalTargetId,
  PrefsSnapshot,
  ProbeResult,
  RevertOutcome,
  UninstallOutcome,
  VaultStatus,
  GatewaySettings
} from '../shared/local'

const api = {
  platform: process.platform,
  local: {
    /** 只读探测本机安装情况，返回结构化报告 */
    detect: (force = false): Promise<LocalReport> => ipcRenderer.invoke('local:detect', force),
    /** 设备编号；首次调用会在主进程生成并持久化 */
    device: (): Promise<DeviceInfo> => ipcRenderer.invoke('local:device'),
    /** 备份列表，用于判断「恢复」是否可用 */
    backups: (): Promise<BackupSummary[]> => ipcRenderer.invoke('local:backups'),
    /** 按备份撤销 */
    revert: (backupId: string): Promise<RevertOutcome> =>
      ipcRenderer.invoke('local:revert', backupId),
    /**
     * 后台完整探测回来时推送（首屏先返回 fast，full 结果晚一步到）。
     * 返回取消订阅函数。
     */
    onDetectUpdate: (callback: (report: LocalReport) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, report: LocalReport): void =>
        callback(report)
      ipcRenderer.on('local:detect:update', listener)
      return () => ipcRenderer.removeListener('local:detect:update', listener)
    },
    /** 启动应用（商店包走 AUMID，CLI 开终端）；provision=true 表示用户已确认写入密钥 */
    open: (
      id: LocalTargetId,
      options?: { provision?: boolean }
    ): Promise<{
      ok: boolean
      code?: string
      message?: string
      label?: string
      /** 确认弹窗要说清「会写成哪个模型」 */
      model?: string
      preference?: string
    }> => ipcRenderer.invoke('local:open', id, options),
    /** 重启应用：先结束进程再启动，配置改动才会生效 */
    restart: (id: LocalTargetId): Promise<{ ok: boolean; code?: string; message?: string }> =>
      ipcRenderer.invoke('local:restart', id),
    /** 读取某应用的真实接入配置（网关地址 / 模型 / 密钥尾号） */
    access: (id: LocalTargetId): Promise<AccessSnapshot> => ipcRenderer.invoke('local:access', id),
    /** 写入模型与密钥：备份 → 原子写 → 回读校验 */
    writeAccess: (payload: {
      targetId: LocalTargetId
      baseUrl: string
      token: string
      model?: string
    }): Promise<AccessWriteOutcome> => ipcRenderer.invoke('local:access:write', payload),
    /** 探活：GET {baseUrl}/v1/models */
    probe: (payload: { baseUrl: string; token: string }): Promise<ProbeResult> =>
      ipcRenderer.invoke('local:probe', payload),
    /** 一键把平台地址与主 Key 写进已安装的应用（幂等，已接入的默认跳过） */
    autoProvision: (options?: { only?: LocalTargetId; force?: boolean }): Promise<{
      total: number
      okCount: number
      applied: string[]
      failed: Array<{ label: string; code?: string; message: string }>
      message: string
      /** 运行中、配置确实改了：这些应用要重启才读得到 */
      needsRestart?: string[]
      /** 配置本来就是最新的：界面上不该再提重启 */
      unchanged?: string[]
    }> => ipcRenderer.invoke('local:auto-provision', options ?? {}),
    /** 主进程自动配置完成后回推，界面据此刷新接入状态 */
    onProvisioned: (
      callback: (result: { okCount: number; applied: string[]; message: string }) => void
    ): (() => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        result: { okCount: number; applied: string[]; message: string }
      ): void => callback(result)
      ipcRenderer.on('local:provisioned', listener)
      return () => ipcRenderer.removeListener('local:provisioned', listener)
    },
    /** 安装源信息：有没有直链、官网下载页 */
    installer: (id: LocalTargetId, force = false): Promise<InstallerInfo | undefined> =>
      ipcRenderer.invoke('local:installer', id, force),
    /** 下载并安装；进度走 onInstallProgress */
    install: (id: LocalTargetId): Promise<InstallOutcome> => ipcRenderer.invoke('local:install', id),
    /** 卸载（商店包直接卸载，独立安装打开系统「应用和功能」） */
    uninstall: (id: LocalTargetId): Promise<UninstallOutcome> =>
      ipcRenderer.invoke('local:uninstall', id),
    onInstallProgress: (callback: (progress: AppInstallProgress) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: AppInstallProgress): void =>
        callback(progress)
      ipcRenderer.on('app:install-progress', listener)
      return () => ipcRenderer.removeListener('app:install-progress', listener)
    }
  },
  gateway: {
    /** 全局接入默认值（地址 / 模型 / 密钥尾号） */
    get: (): Promise<GatewaySettings> => ipcRenderer.invoke('gateway:get'),
    /** 拉取网关模型目录；密钥留空则用本地保管的那把 */
    models: (payload: { baseUrl: string; token: string }): Promise<ModelListResult> =>
      ipcRenderer.invoke('gateway:models', payload),
    save: (payload: {
      baseUrl?: string
      model?: string
      token?: string
      clearKey?: boolean
    }): Promise<GatewaySettings> => ipcRenderer.invoke('gateway:save', payload)
  },
  api: {
    /** 模型价目表（匿名接口，不需要登录） */
    models: (): Promise<ModelCatalogResult> => ipcRenderer.invoke('api:models'),
    /** 概览数据：余额 / 用量 / 趋势 / 模型分布 / 最近请求 */
    dashboard: (payload?: { sourceApp?: string }): Promise<DashboardResult> =>
      ipcRenderer.invoke('api:dashboard', payload ?? {}),
    /** 请求明细分页：概览「查看全部」用 */
    logs: (query?: RequestLogQuery): Promise<RequestLogPage> =>
      ipcRenderer.invoke('api:logs', query ?? {}),
    /** 请求明细的模型筛选项：usage?groupBy=model，只含窗口内真用过的模型 */
    logModels: (payload?: { sourceApp?: string; days?: number }): Promise<RequestLogModelOptions> =>
      ipcRenderer.invoke('api:log-models', payload ?? {})
  },
  auth: {
    status: (): Promise<{ loggedIn: boolean; expiresAt: number | null; needsRefresh: boolean }> =>
      ipcRenderer.invoke('auth:status'),
    /** 用户资料：平台 /me 优先，失败回退 idToken */
    profile: (): Promise<ProfileResult> => ipcRenderer.invoke('auth:profile'),
    /**
     * 从平台取主 Key 并写入 vault。
     * 不传参：本地已有密钥就跳过；传 { force: true }：忽略本地重新取一次（排查用）。
     */
    provisionKey: (options?: { force?: boolean }): Promise<{
      ok: boolean
      code?: string
      hint?: string
      /** 平台返回的密钥与本地已有的不是同一把 */
      changed?: boolean
      message?: string
    }> =>
      ipcRenderer.invoke('auth:provision-key', options),
    /**
     * 轮换主 Key：旧 Key 立即失效，并重写所有已安装应用的配置。
     * 危险操作，界面必须先二次确认；平台限流 10 次/分钟。
     */
    rotateKey: (): Promise<{
      ok: boolean
      code?: string
      message?: string
      hint?: string
      previousHint?: string
      source?: 'rotate' | 'reveal'
      applied?: string[]
      failed?: Array<{ label: string; message: string }>
      needsRestart?: string[]
      /** 密钥已轮换但本地没存下新 Key：旧 Key 已失效，必须重新登录 */
      keyLost?: boolean
    }> => ipcRenderer.invoke('auth:rotate-key'),
    start: (): Promise<{ ok: boolean; code?: string; message?: string; pending?: boolean }> =>
      ipcRenderer.invoke('auth:start'),
    /** 浏览器被关掉后重开：有进行中的流程就重开同一个授权页 */
    reopen: (): Promise<{ ok: boolean; code?: string; message?: string; pending?: boolean }> =>
      ipcRenderer.invoke('auth:reopen'),
    cancel: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('auth:cancel'),
    onResult: (
      callback: (result: { ok: boolean; code?: string; message?: string }) => void
    ): (() => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        result: { ok: boolean; code?: string; message?: string }
      ): void => callback(result)
      ipcRenderer.on('auth:result', listener)
      return () => ipcRenderer.removeListener('auth:result', listener)
    },
    logout: (): Promise<{ ok: boolean; reverted?: string[]; failed?: string[] }> =>
      ipcRenderer.invoke('auth:logout')
  },
  vault: {
    status: (): Promise<VaultStatus> => ipcRenderer.invoke('vault:status'),
    set: (key: string): Promise<{ ok: boolean; status?: VaultStatus; message?: string }> =>
      ipcRenderer.invoke('vault:set', key),
    clear: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('vault:clear')
  },
  prefs: {
    read: (): Promise<PrefsSnapshot> => ipcRenderer.invoke('prefs:read'),
    setOption: (payload: {
      appId: string
      optionId: string
      value: boolean
    }): Promise<PrefsSnapshot> => ipcRenderer.invoke('prefs:set-option', payload),
    setDisabled: (payload: { appId: string; disabled: boolean }): Promise<PrefsSnapshot> =>
      ipcRenderer.invoke('prefs:set-disabled', payload),
    /** 用途偏好：向导与设置页共用 */
    setModelPreference: (payload: {
      id: ModelPreferenceId
      source: 'onboarding' | 'settings'
    }): Promise<PrefsSnapshot> => ipcRenderer.invoke('prefs:set-model-preference', payload),
    /** 概览提示条点「不用了」 */
    dismissModelPreferencePrompt: (): Promise<PrefsSnapshot> =>
      ipcRenderer.invoke('prefs:dismiss-model-preference'),
    /** 向导里记「看到了 / 稍后设置」：只记事件，不改偏好 */
    logModelPref: (payload: { event: 'exposed' | 'skipped' }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('prefs:log-model-pref', payload)
  },
  /** 首启向导：是否已走完 / 标记走完（走完或跳过都算） */
  onboarding: {
    get: (): Promise<{ done: boolean }> => ipcRenderer.invoke('onboarding:get'),
    complete: (): Promise<{ done: boolean }> => ipcRenderer.invoke('onboarding:complete')
  },
  /** 概览顶部三步清单：与向导分开记，清单是自动完成的 */
  checklist: {
    get: (): Promise<{ done: boolean }> => ipcRenderer.invoke('checklist:get'),
    complete: (): Promise<{ done: boolean }> => ipcRenderer.invoke('checklist:complete')
  },
  /** 余额 / 预算提醒开关（系统通知） */
  alerts: {
    get: (): Promise<{ enabled: boolean }> => ipcRenderer.invoke('alerts:get'),
    setEnabled: (enabled: boolean): Promise<{ enabled: boolean }> =>
      ipcRenderer.invoke('alerts:set-enabled', enabled)
  },
  /** 更新日志：刚更新过时取一次「本次更新内容」，看过之后记下版本 */
  changelog: {
    pending: (): Promise<{ from: string; to: string } | null> =>
      ipcRenderer.invoke('changelog:pending'),
    seen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('changelog:seen')
  },
  /** 外观偏好：跟随系统 / 浅色 / 深色，落盘并同步 nativeTheme */
  appearance: {
    get: (): Promise<AppearanceSnapshot> => ipcRenderer.invoke('appearance:get'),
    set: (preference: ThemePreference): Promise<AppearanceSnapshot> =>
      ipcRenderer.invoke('appearance:set', preference)
  },
  app: {
    settings: (): Promise<AppSettings> => ipcRenderer.invoke('app:settings'),
    setAutoStart: (enabled: boolean): Promise<boolean> =>
      ipcRenderer.invoke('app:autostart:set', enabled),
    openLogs: (): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke('app:open-logs'),
    /**
     * 导出诊断包第一步：组装并返回包内清单，不落盘。
     * 界面据此展示「这次会导出什么」，用户确认后才调用 exportDiagnostics 保存。
     */
    previewDiagnostics: (payload?: { note?: string }): Promise<{
      ok: boolean
      code?: string
      fileName?: string
      included?: string[]
      warnings?: string[]
      bytes?: number
    }> => ipcRenderer.invoke('app:diagnostics:preview', payload ?? {}),
    /**
     * 导出诊断包：主进程组装并脱敏后弹保存对话框。
     * cancelled 表示用户在对话框里取消了，不是错误。
     */
    exportDiagnostics: (payload?: { note?: string }): Promise<{
      ok: boolean
      cancelled?: boolean
      code?: string
      path?: string
      fileName?: string
      included?: string[]
      warnings?: string[]
      bytes?: number
    }> => ipcRenderer.invoke('app:export-diagnostics', payload ?? {}),
    /** 打开外部链接（仅 http/https） */
    openUrl: (url: string): Promise<{ ok: boolean; message?: string }> =>
      ipcRenderer.invoke('app:open-url', url),
    /** 卸载前要还原哪些应用（只取每个目标最近一次备份） */
    uninstallPlan: (): Promise<{
      items: Array<{
        targetId: LocalTargetId
        label: string
        backupId: string
        createdAt: string
        sourcePath: string
        created?: boolean
      }>
      corrupt?: boolean
    }> => ipcRenderer.invoke('app:uninstall:plan'),
    /** 还原配置 → 清密钥 → 启动卸载程序（成功后主进程自行退出） */
    uninstall: (): Promise<{
      ok: boolean
      reverted: string[]
      failed: string[]
      cleaned: string[]
      message?: string
      launched?: boolean
    }> => ipcRenderer.invoke('app:uninstall'),
    quit: (): void => ipcRenderer.send('app:quit'),
    /** 主进程要求跳转（如点了余额提醒）：返回取消订阅 */
    onNavigate: (callback: (path: string) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, path: string): void => callback(path)
      ipcRenderer.on('app:navigate', listener)
      return () => ipcRenderer.removeListener('app:navigate', listener)
    }
  },
  update: {
    /** 检查更新；force 会跳过 60 秒缓存 */
    check: (force = false): Promise<UpdateCheckResult> => ipcRenderer.invoke('update:check', force),
    /** 上次检查结果（主进程后台已经查过时，页面一进来就有数据） */
    last: (): Promise<UpdateCheckResult | null> => ipcRenderer.invoke('update:last'),
    /** 下载当前新版本的安装包，进度走 onProgress */
    download: (): Promise<DownloadResult> => ipcRenderer.invoke('update:download'),
    /** 拉起安装器（Windows 会先退出应用，macOS 打开 dmg） */
    install: (): Promise<InstallResult> => ipcRenderer.invoke('update:install'),
    /** 打开 Release 页面 */
    openPage: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('update:open-page'),
    onAvailable: (callback: (result: UpdateCheckResult) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, result: UpdateCheckResult): void =>
        callback(result)
      ipcRenderer.on('update:available', listener)
      return () => ipcRenderer.removeListener('update:available', listener)
    },
    /** 托盘里点了「更新至 x.y.z」：主进程让界面打开更新弹窗 */
    onOpen: (callback: () => void): (() => void) => {
      const listener = (): void => callback()
      ipcRenderer.on('update:open', listener)
      return () => ipcRenderer.removeListener('update:open', listener)
    },
    onProgress: (callback: (progress: DownloadProgress) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: DownloadProgress): void =>
        callback(progress)
      ipcRenderer.on('update:progress', listener)
      return () => ipcRenderer.removeListener('update:progress', listener)
    }
  },
  win: {
    minimize: (): void => ipcRenderer.send('win:minimize'),
    maximize: (): void => ipcRenderer.send('win:maximize'),
    close: (): void => ipcRenderer.send('win:close'),
    onMaximizedChange: (callback: (maximized: boolean) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, maximized: boolean): void => {
        callback(maximized)
      }
      ipcRenderer.on('win:maximized', listener)
      return () => {
        ipcRenderer.removeListener('win:maximized', listener)
      }
    }
  }
}

contextBridge.exposeInMainWorld('onekit', api)
