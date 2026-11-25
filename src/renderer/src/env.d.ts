import type {
  ApplyOutcome,
  AppSettings,
  BackupSummary,
  DeviceInfo,
  LocalReport,
  LocalTargetId,
  PrefsSnapshot,
  RevertOutcome
} from '@shared/local'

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

export interface CpilotApi {
  platform: string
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
