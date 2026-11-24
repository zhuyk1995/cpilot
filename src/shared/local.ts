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
