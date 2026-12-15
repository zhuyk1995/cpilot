import type {
  AccessSnapshot,
  ModelListResult,
  AccessWriteOutcome,
  AppInstallProgress,
  AppSettings,
  BackupSummary,
  DeviceInfo,
  GatewaySettings,
  InstallerInfo,
  InstallOutcome,
  LocalReport,
  LocalTargetId,
  PrefsSnapshot,
  ProbeResult,
  RevertOutcome,
  UninstallOutcome,
  VaultStatus
} from '@shared/local'
import type { ModelPreferenceId } from '@shared/model-preset'
import type { DashboardResult, ModelCatalogResult } from '@shared/api'
import type {
  RequestLogModelOptions,
  RequestLogPage,
  RequestLogQuery
} from '@shared/requests'
import type { AppearanceSnapshot, ThemePreference } from '@shared/appearance'
import type { ProfileResult } from '@shared/profile'
import type {
  DownloadProgress,
  DownloadResult,
  InstallResult,
  UpdateCheckResult
} from '@shared/update'

export {}

export interface CpilotWindowApi {
  minimize: () => void
  maximize: () => void
  close: () => void
  onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
}

export interface CpilotLocalApi {
  detect: (force?: boolean) => Promise<LocalReport>
  /** 后台完整探测结果（首屏返回 fast 之后异步到达） */
  onDetectUpdate: (callback: (report: LocalReport) => void) => () => void
  device: () => Promise<DeviceInfo>
  backups: () => Promise<BackupSummary[]>
  revert: (backupId: string) => Promise<RevertOutcome>
  open: (
    id: LocalTargetId,
    options?: { provision?: boolean }
  ) => Promise<{
    ok: boolean
    code?: string
    message?: string
    label?: string
    /** 确认弹窗要说清「会写成哪个模型」 */
    model?: string
    preference?: string
  }>

  restart: (id: LocalTargetId) => Promise<{ ok: boolean; code?: string; message?: string }>
  access: (id: LocalTargetId) => Promise<AccessSnapshot>
  writeAccess: (payload: {
    targetId: LocalTargetId
    baseUrl: string
    token: string
    model?: string
  }) => Promise<AccessWriteOutcome>
  probe: (payload: { baseUrl: string; token: string }) => Promise<ProbeResult>
  autoProvision: (options?: { only?: LocalTargetId; force?: boolean }) => Promise<{
    total: number
    okCount: number
    applied: string[]
    failed: Array<{ label: string; code?: string; message: string }>
    message: string
    /** 运行中、配置确实改了：这些应用要重启才读得到 */
    needsRestart?: string[]
    /** 配置本来就是最新的：界面上不该再提重启 */
    unchanged?: string[]
  }>
  onProvisioned: (
    callback: (result: { okCount: number; applied: string[]; message: string }) => void
  ) => () => void
  installer: (id: LocalTargetId, force?: boolean) => Promise<InstallerInfo | undefined>
  install: (id: LocalTargetId) => Promise<InstallOutcome>
  uninstall: (id: LocalTargetId) => Promise<UninstallOutcome>
  onInstallProgress: (callback: (progress: AppInstallProgress) => void) => () => void
}

export interface CpilotGatewayApi {
  get: () => Promise<GatewaySettings>
  models: (payload: { baseUrl: string; token: string }) => Promise<ModelListResult>
  save: (payload: {
    baseUrl?: string
    model?: string
    token?: string
    clearKey?: boolean
  }) => Promise<GatewaySettings>
}

export interface CpilotUninstallPlanItem {
  targetId: LocalTargetId
  label: string
  backupId: string
  createdAt: string
  sourcePath: string
  /** 接入时新建的文件：还原时会整份删除 */
  created?: boolean
}

export interface CpilotUninstallPlan {
  items: CpilotUninstallPlanItem[]
  corrupt?: boolean
}

export interface CpilotUninstallResult {
  ok: boolean
  reverted: string[]
  failed: string[]
  /** 已清理的本地状态（vault.bin / gateway.json / auth.bin / apps/） */
  cleaned: string[]
  message?: string
  launched?: boolean
}

export interface CpilotDiagnosticsResult {
  ok: boolean
  /** 用户在保存对话框里取消：不算失败，界面安静退出 */
  cancelled?: boolean
  code?: string
  path?: string
  fileName?: string
  /** 包内包含的文件清单 */
  included?: string[]
  /** 脱敏自检的提示（正常为空） */
  warnings?: string[]
  bytes?: number
}

export interface CpilotDiagnosticsPreview {
  ok: boolean
  code?: string
  fileName?: string
  /** 包内包含的文件清单（预览里逐条展示） */
  included?: string[]
  /** 脱敏自检的提示（正常为空） */
  warnings?: string[]
  bytes?: number
}

export interface CpilotAppApi {
  settings: () => Promise<AppSettings>
  setAutoStart: (enabled: boolean) => Promise<boolean>
  openLogs: () => Promise<{ ok: boolean; message?: string }>
  /** 导出前预览包内清单（不落盘） */
  previewDiagnostics: (payload?: { note?: string }) => Promise<CpilotDiagnosticsPreview>
  exportDiagnostics: (payload?: { note?: string }) => Promise<CpilotDiagnosticsResult>
  openUrl: (url: string) => Promise<{ ok: boolean; message?: string }>
  uninstallPlan: () => Promise<CpilotUninstallPlan>
  uninstall: () => Promise<CpilotUninstallResult>
  quit: () => void
  /** 主进程要求跳转（如点了余额提醒） */
  onNavigate: (callback: (path: string) => void) => () => void
}

export interface CpilotPrefsApi {
  read: () => Promise<PrefsSnapshot>
  setOption: (payload: { appId: string; optionId: string; value: boolean }) => Promise<PrefsSnapshot>
  setDisabled: (payload: { appId: string; disabled: boolean }) => Promise<PrefsSnapshot>
  /** 用途偏好：向导与设置页共用 */
  setModelPreference: (payload: {
    id: ModelPreferenceId
    source: 'onboarding' | 'settings'
  }) => Promise<PrefsSnapshot>
  dismissModelPreferencePrompt: () => Promise<PrefsSnapshot>
  logModelPref: (payload: { event: 'exposed' | 'skipped' }) => Promise<{ ok: boolean }>
}

/** 首启向导：走完或跳过后记下，之后启动直接进主界面 */
export interface CpilotOnboardingApi {
  get: () => Promise<{ done: boolean }>
  complete: () => Promise<{ done: boolean }>
}

/** 概览顶部三步清单：自动完成，与向导各自记各自的标记 */
export interface CpilotChecklistApi {
  get: () => Promise<{ done: boolean }>
  complete: () => Promise<{ done: boolean }>
}

export interface CpilotAlertsApi {
  get: () => Promise<{ enabled: boolean }>
  setEnabled: (enabled: boolean) => Promise<{ enabled: boolean }>
}

export interface CpilotChangelogApi {
  pending: () => Promise<{ from: string; to: string } | null>
  seen: () => Promise<{ ok: boolean }>
}

export interface CpilotAppearanceApi {
  get: () => Promise<AppearanceSnapshot>
  set: (preference: ThemePreference) => Promise<AppearanceSnapshot>
}

export interface OnekitApiGroup {
  models: () => Promise<ModelCatalogResult>
  dashboard: (payload?: { sourceApp?: string }) => Promise<DashboardResult>
  logs: (query?: RequestLogQuery) => Promise<RequestLogPage>
  logModels: (payload?: { sourceApp?: string; days?: number }) => Promise<RequestLogModelOptions>
}

export interface CpilotRotateKeyResult {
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
}

export interface CpilotAuthApi {
  status: () => Promise<{ loggedIn: boolean; expiresAt: number | null; needsRefresh: boolean }>
  profile: () => Promise<ProfileResult>
  /** 从平台取主 Key；{ force: true } 时忽略本地已有密钥重新取 */
  provisionKey: (options?: { force?: boolean }) => Promise<{
    ok: boolean
    code?: string
    hint?: string
    /** 平台返回的密钥与本地已有的不是同一把 */
    changed?: boolean
    message?: string
  }>
  /** 轮换主 Key：旧 Key 立即失效，并重写所有已安装应用；需二次确认 */
  rotateKey: () => Promise<CpilotRotateKeyResult>
  start: () => Promise<{ ok: boolean; code?: string; message?: string; pending?: boolean }>
  /** 浏览器被关掉后重开：有进行中的流程就重开同一个授权页 */
  reopen: () => Promise<{ ok: boolean; code?: string; message?: string; pending?: boolean }>
  cancel: () => Promise<{ ok: boolean }>
  onResult: (
    callback: (result: { ok: boolean; code?: string; message?: string }) => void
  ) => () => void
  logout: () => Promise<{ ok: boolean; reverted?: string[]; failed?: string[] }>
}

export interface CpilotVaultApi {
  status: () => Promise<VaultStatus>
  set: (key: string) => Promise<{ ok: boolean; status?: VaultStatus; message?: string }>
  clear: () => Promise<{ ok: boolean }>
}

export interface CpilotUpdateApi {
  check: (force?: boolean) => Promise<UpdateCheckResult>
  last: () => Promise<UpdateCheckResult | null>
  download: () => Promise<DownloadResult>
  install: () => Promise<InstallResult>
  openPage: () => Promise<{ ok: boolean }>
  onAvailable: (callback: (result: UpdateCheckResult) => void) => () => void
  /** 托盘里点了「更新至 x.y.z」 */
  onOpen: (callback: () => void) => () => void
  onProgress: (callback: (progress: DownloadProgress) => void) => () => void
}

export interface OnekitApi {
  platform: string
  vault: CpilotVaultApi
  gateway: CpilotGatewayApi
  api: OnekitApiGroup
  auth: CpilotAuthApi
  win: CpilotWindowApi
  local: CpilotLocalApi
  app: CpilotAppApi
  prefs: CpilotPrefsApi
  onboarding: CpilotOnboardingApi
  checklist: CpilotChecklistApi
  alerts: CpilotAlertsApi
  changelog: CpilotChangelogApi
  appearance: CpilotAppearanceApi
  update: CpilotUpdateApi
}

declare global {
  interface Window {
    onekit?: OnekitApi
  }
}
