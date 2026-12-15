/**
 * 主进程与渲染进程共享的本地探测类型。
 * 只放纯类型，不放运行时代码，避免两侧构建产物互相牵连。
 */

import type { ModelPreferenceId } from './model-preset'
import type { ErrorCode } from './errors'

export type LocalTargetId =
  | 'claude'
  | 'chatgpt'
  | 'claude-code'
  | 'deepseek'
  | 'loop'
  | 'callfans-lite'
  | 'aigc-studio'

/** 安装来源：商店包 / 已知路径 / 开始菜单入口 / 未识别 */
export type InstallSource = 'appx' | 'path' | 'pwa' | 'unknown'

/**
 * 应用图标：从本机安装包里读出来的官方图标（data URL）。
 * 取不到就没有这个字段，界面回退到内置图形。
 */
export interface AppIcon {
  /** data:image/png;base64 */
  url: string
  /** 图标自带底板（如 Claude 的橙色圆角块）；false 表示单色线条，需要按主题反色 */
  plated: boolean
}

export interface LocalAppState {
  id: LocalTargetId
  label: string
  /** 是否找到可执行文件（桌面端为安装目录 / 应用包） */
  installed: boolean
  /**
   * 还没法判断装没装：首屏拿不到系统清单时（首次启动、清单缓存为空），
   * 商店包类应用只能等后台查询回来。界面应显示「检测中…」而不是「未安装」。
   */
  pending?: boolean
  /** 应用当前是否在运行（配置改动需要重启才生效） */
  running?: boolean
  /**
   * 当前实例最早那个进程的启动时间（毫秒时间戳）；拿不到时为空。
   * 与 `lastWriteAt` 一起决定「要不要提示重启」，见 shared/restart.ts。
   */
  runningSince?: number
  /**
   * 我们最后一次把接入配置写进这个应用的时间（毫秒时间戳）；从没写过时为空。
   * 只记我们自己写的：应用自己也会重写配置文件，用文件 mtime 会把它的写入误判成用户的改动。
   */
  lastWriteAt?: number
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
  /** 本机安装包里读到的官方图标；拿不到时为空，界面用内置图形兜底 */
  icon?: AppIcon
  /** 安装来源：PowerShell 查到的商店包（AppX/MSIX）或磁盘路径 */
  installSource?: InstallSource
  /** 启动标识：商店包为 AUMID，独立安装为 exe 绝对路径 */
  launchId?: string
  /** 已接入时配置里的网关地址 */
  baseUrl?: string
  /** 已接入时配置里的默认模型 */
  model?: string
  /** 接入配置的落点（给人看的路径） */
  accessPath?: string
  /** 接入方式说明，如「Claude Code 设置」「Codex 配置」「桌面端网关」 */
  accessMethod?: string
  /** 安装包清单里声明的最新版本；没有声明时为空 */
  latestVersion?: string
  /** 清单版本高于本机版本时为 true（只比数字段，预发布按正式版处理） */
  updateAvailable?: boolean
}

export interface LocalReport {
  platform: string
  scannedAt: string
  durationMs: number
  apps: LocalAppState[]
  /** fast = 只用本地路径/注册表/上次清单得出的结果；full = 已重新查询系统清单 */
  phase?: 'fast' | 'full'
  /** 本次结果基于过期缓存，后台还会再刷一次 */
  stale?: boolean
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
  /** 最近一次导出诊断包；从未导出过则缺省 */
  lastDiagnostics?: { at: string; path: string }
}

/** 备份摘要：详情页据此判断「恢复」是否可用 */
export interface BackupSummary {
  backupId: string
  targetId: LocalTargetId
  createdAt: string
  sourcePath: string
  /** 接入时新建的文件：恢复 = 删除它 */
  created?: boolean
}

/** 撤销结果 */
export interface RevertOutcome {
  ok: boolean
  restoredPath?: string
  alreadyRestored?: boolean
  code?: ErrorCode
  message?: string
}

/** 界面偏好快照：可选项开关、停用列表与用途偏好 */
export interface PrefsSnapshot {
  options: Record<string, Record<string, boolean>>
  disabled: string[]
  /** 用户选过的用途偏好；缺失即视为没选过 */
  modelPreference?: { id: ModelPreferenceId; source: string; chosenAt: string }
  /** 概览提示条点过「不用了」的时间 */
  modelPreferencePromptDismissedAt?: string
}

/** 本地密钥保管状态：只暴露后 4 位，永不回传完整密钥 */
export interface VaultStatus {
  configured: boolean
  hint?: string
  updatedAt?: string
}

/** 全局接入默认值：网关地址、默认模型与密钥（密钥只回传尾号） */
export interface GatewaySettings {
  baseUrl: string
  model: string
  keyTail?: string
  hasKey: boolean
  /**
   * 平台默认网关。密钥由平台签发，只对平台网关有效；
   * 当前地址与它不同源时，界面提示「密钥可能不被接受」。
   */
  platformBaseUrl?: string
}

/** 接入读取结果：任何一项都可能为空，UI 需要按空态渲染 */
export interface AccessSnapshot {
  configured: boolean
  baseUrl?: string
  model?: string
  tokenTail?: string
  configPath?: string
  method?: string
  /** 只读说明，例如「钥匙已加密，无法从配置读出尾号」 */
  note?: string
}

export interface AccessWriteInput {
  targetId: LocalTargetId
  baseUrl: string
  token: string
  model?: string
}

export interface AccessWriteOutcome {
  ok: boolean
  code?: ErrorCode
  message?: string
  /** 技术细节，只进日志 */
  detail?: string
  configPath?: string
  backupId?: string
  /** 写入后回读到的接入态，UI 可直接替换展示 */
  state?: AccessSnapshot
  /**
   * 这次写入是否真的改动了配置（幂等命中时 false）。
   * 值没变就不该提示「重启后才生效」——磁盘上本来就是同一份内容。
   */
  changed?: boolean
}

/** 网关模型目录：只取 id 与归属方，供接入表单下拉选择 */
export interface ModelOption {
  id: string
  ownedBy?: string
}

export interface ModelListResult {
  ok: boolean
  models: ModelOption[]
  code?: 'ok' | ErrorCode
  message?: string
  latencyMs?: number
  /** 实际请求的地址（host + path）：401 时能立刻看出是不是打错了网关 */
  target?: string
}

/** 探活结果：区分 200 / 401 / 402 / 429 / 网络不通，便于给出可操作提示 */
export interface ProbeResult {
  ok: boolean
  status?: number
  code?: 'ok' | ErrorCode
  message?: string
  latencyMs?: number
  modelCount?: number
  /** 实际请求的地址（host + path）：401 时能立刻看出是不是打错了网关 */
  target?: string
}

/** 安装包来源：直链可下载时 hasDirectDownload = true */
export interface InstallerInfo {
  targetId: LocalTargetId
  hasDirectDownload: boolean
  /**
   * 清单里明确没有当前系统的安装包（例如 Loop 目前只有 Windows 包）。
   * 与「没有直链」是两件事：前者不该让用户反复点重试，后者才是「安装包准备中」。
   */
  unsupportedPlatform?: boolean
  /** 平台不支持时给用户看的说明，含已有的平台列表 */
  platformNote?: string
  pageUrl: string
  downloadUrl?: string
  sizeHint?: string
  /** 清单声明的最新版本；没有就是「未提供」 */
  latestVersion?: string
  /** 该版本的更新说明 */
  notes?: string
}

export interface AppInstallProgress {
  targetId: LocalTargetId
  phase: 'download' | 'verify' | 'install' | 'done' | 'error'
  received: number
  total: number
  percent: number
  bytesPerSecond: number
  /** 统一错误码：phase 为 error 时由界面据此取文案 */
  code?: ErrorCode
  message?: string
}

export interface InstallOutcome {
  ok: boolean
  code?: ErrorCode
  message?: string
  /** 技术细节，只进日志 */
  detail?: string
  /** 是否已拉起安装器 / 下载页 */
  launched?: boolean
  path?: string
}

export interface UninstallOutcome {
  ok: boolean
  code?: ErrorCode
  message?: string
  /** 技术细节，只进日志 */
  detail?: string
}
