import type {
  ApplyOutcome,
  AppSettings,
  BackupSummary,
  DeviceInfo,
  LocalReport,
  LocalTargetId,
  PrefsSnapshot,
  RevertOutcome,
  VaultStatus
} from '@shared/local'
import type { DashboardResult, ModelCatalogResult } from '@shared/api'
import type { ProfileResult } from '@shared/profile'

export {}

export interface CpilotWindowApi {
  minimize: () => void
  maximize: () => void
  close: () => void
  onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
}

export interface CpilotLocalApi {
  detect: () => Promise<LocalReport>
  device: () => Promise<DeviceInfo>
  backups: () => Promise<BackupSummary[]>
  apply: (payload: {
    targetIds: LocalTargetId[]
    baseUrl: string
    token: string
  }) => Promise<ApplyOutcome>
  revert: (backupId: string) => Promise<RevertOutcome>
}

export interface CpilotAppApi {
  settings: () => Promise<AppSettings>
  setAutoStart: (enabled: boolean) => Promise<boolean>
  openLogs: () => Promise<{ ok: boolean; message?: string }>
  quit: () => void
}

export interface CpilotPrefsApi {
  read: () => Promise<PrefsSnapshot>
  setOption: (payload: { appId: string; optionId: string; value: boolean }) => Promise<PrefsSnapshot>
  setDisabled: (payload: { appId: string; disabled: boolean }) => Promise<PrefsSnapshot>
}

export interface CpilotApiGroup {
  models: () => Promise<ModelCatalogResult>
  dashboard: (payload?: { sourceApp?: string }) => Promise<DashboardResult>
}

export interface CpilotAuthApi {
  status: () => Promise<{ loggedIn: boolean; expiresAt: number | null; needsRefresh: boolean }>
  profile: () => Promise<ProfileResult>
  start: () => Promise<{ ok: boolean; code?: string; message?: string; pending?: boolean }>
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

export interface CpilotApi {
  platform: string
  vault: CpilotVaultApi
  api: CpilotApiGroup
  auth: CpilotAuthApi
  win: CpilotWindowApi
  local: CpilotLocalApi
  app: CpilotAppApi
  prefs: CpilotPrefsApi
}

declare global {
  interface Window {
    cpilot?: CpilotApi
  }
}
