/**
 * 主进程与渲染进程共享的本地探测类型。
 * 只放纯类型，不放运行时代码，避免两侧构建产物互相牵连。
 */

export type LocalTargetId = 'claude' | 'chatgpt' | 'claude-code'

export interface LocalAppState {
  id: LocalTargetId
  label: string
  /** 是否找到可执行文件（桌面端为安装目录 / 应用包） */
  installed: boolean
  /** 版本号；无法探测时为空（例如桌面端不提供 --version） */
  version?: string
  /** 实际命中的可执行文件绝对路径 */
  binaryPath?: string
  /** 候选配置文件的主路径，仅用于展示与后续写入，不包含内容 */
  configPath?: string
  /** 主配置文件是否存在 */
  configExists: boolean
  /** 配置中是否已出现受管键（只判断键名，不读取值） */
  connected: boolean
  /** 已接入时，密钥末 4 位；无法判断时为空。永不回传完整密钥 */
  keyFingerprint?: string
  /** 探测过程中的非致命问题，用于排查 */
  error?: string
}

export interface LocalReport {
  platform: string
  scannedAt: string
  durationMs: number
  apps: LocalAppState[]
}

/** 已安装且配置可用 */
export function isReady(state: LocalAppState | undefined): boolean {
  return Boolean(state?.installed && state.configExists && state.connected)
}

/** 设备编号（隐私条款中的「设备编号」即 id） */
export interface DeviceInfo {
  id: string
  short: string
  createdAt: string
}

/** 应用级设置：渲染进程只需读到这里列出的字段 */
export interface AppSettings {
  version: string
  platform: string
  /** 开机自启（仅托盘，不打开主窗口） */
  autoStart: boolean
  /** 日志目录绝对路径，用于「打开日志文件夹」 */
  logDir: string
  device: DeviceInfo
}

/** 备份摘要：详情页据此判断「恢复」是否可用 */
export interface BackupSummary {
  backupId: string
  targetId: LocalTargetId
  createdAt: string
  sourcePath: string
}

/** 接入结果（跨进程传输用的精简结构，不回传完整 diff 文本） */
export interface ApplyOutcome {
  ok: boolean
  backupId?: string
  /** 失败时的用户可读原因 */
  message?: string
  changes: Array<{ targetId: LocalTargetId; path: string; changedLines: number }>
}

/** 撤销结果 */
export interface RevertOutcome {
  ok: boolean
  restoredPath?: string
  alreadyRestored?: boolean
  message?: string
}

/** 界面偏好快照：可选项开关与停用列表 */
export interface PrefsSnapshot {
  options: Record<string, Record<string, boolean>>
  disabled: string[]
}

/** 本地密钥保管状态：只暴露后 4 位，永不回传完整密钥 */
export interface VaultStatus {
  configured: boolean
  hint?: string
  updatedAt?: string
}
