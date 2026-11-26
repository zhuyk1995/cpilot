import { contextBridge, ipcRenderer } from 'electron'
import type { DashboardResult, ModelCatalogResult } from '../shared/api'
import type { ProfileResult } from '../shared/profile'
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
} from '../shared/local'

const api = {
  platform: process.platform,
  local: {
    /** 只读探测本机安装情况，返回结构化报告 */
    detect: (): Promise<LocalReport> => ipcRenderer.invoke('local:detect'),
    /** 设备编号；首次调用会在主进程生成并持久化 */
    device: (): Promise<DeviceInfo> => ipcRenderer.invoke('local:device'),
    /** 备份列表，用于判断「恢复」是否可用 */
    backups: (): Promise<BackupSummary[]> => ipcRenderer.invoke('local:backups'),
    /** 接入：备份 → 写盘 → 回读校验，失败自动回滚 */
    apply: (payload: {
      targetIds: LocalTargetId[]
      baseUrl: string
      token: string
    }): Promise<ApplyOutcome> => ipcRenderer.invoke('local:apply', payload),
    /** 按备份撤销 */
    revert: (backupId: string): Promise<RevertOutcome> =>
      ipcRenderer.invoke('local:revert', backupId)
  },
  api: {
    /** 模型价目表（匿名接口，不需要登录） */
    models: (): Promise<ModelCatalogResult> => ipcRenderer.invoke('api:models'),
    /** 概览数据：余额 / 用量 / 趋势 / 模型分布 / 最近请求 */
    dashboard: (payload?: { sourceApp?: string }): Promise<DashboardResult> =>
      ipcRenderer.invoke('api:dashboard', payload ?? {})
  },
  auth: {
    status: (): Promise<{ loggedIn: boolean; expiresAt: number | null; needsRefresh: boolean }> =>
      ipcRenderer.invoke('auth:status'),
    /** 用户资料：平台 /me 优先，失败回退 idToken */
    profile: (): Promise<ProfileResult> => ipcRenderer.invoke('auth:profile'),
    start: (): Promise<{ ok: boolean; code?: string; message?: string }> =>
      ipcRenderer.invoke('auth:start'),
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
      ipcRenderer.invoke('prefs:set-disabled', payload)
  },
  app: {
    settings: (): Promise<AppSettings> => ipcRenderer.invoke('app:settings'),
    setAutoStart: (enabled: boolean): Promise<boolean> =>
      ipcRenderer.invoke('app:autostart:set', enabled),
    openLogs: (): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke('app:open-logs'),
    quit: (): void => ipcRenderer.send('app:quit')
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

contextBridge.exposeInMainWorld('cpilot', api)
