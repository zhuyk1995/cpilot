import type { LocalAppState } from '@shared/local'

export interface ApplyAllResult {
  total: number
  okCount: number
  applied: string[]
  failed: Array<{ label: string; code?: string; message: string }>
  message: string
  /** 运行中、配置确实改了：这些应用要重启才读得到 */
  needsRestart: string[]
}

/**
 * 确保 vault 里有可用的主 Key。
 * 新版本登录回调已自动签发；这里为「已登录但 vault 为空」的老会话补签一次。
 */
export async function ensureProvisionedKey(): Promise<boolean> {
  const auth = window.onekit?.auth
  const vault = window.onekit?.vault
  if (!auth || !vault) return false

  const status = await vault.status().catch(() => null)
  if (status?.configured) return true

  const result = await auth.provisionKey().catch(() => ({ ok: false }))
  return result.ok
}

/**
 * 把「设置 → 模型与密钥」里的默认值写入本机已安装的应用。
 * 实际写入在主进程（与登录后自动配置同一份实现）：改过的有备份、
 * 新建的有登记，卸载时都能还原。force=true 时连已接入的也重写。
 */
export async function applyToInstalledAgents(force = false): Promise<ApplyAllResult> {
  const localApi = window.onekit?.local
  if (!localApi?.autoProvision) {
    return {
      total: 0,
      okCount: 0,
      applied: [],
      failed: [],
      message: '当前环境不支持自动配置',
      needsRestart: []
    }
  }

  const result = await localApi.autoProvision({ force })
  return {
    total: result.total,
    okCount: result.okCount,
    applied: result.applied,
    failed: result.failed.map((item) => ({ label: item.label, code: item.code, message: item.message })),
    message: result.message || (force ? '没有检测到需要配置的应用' : ''),
    needsRestart: result.needsRestart ?? []
  }
}

/** 概览用：已安装但还没接入的应用（DeepSeek / Loop 在应用内自配，不算） */
export function pendingTargets(apps: Record<string, LocalAppState> | undefined): LocalAppState[] {
  if (!apps) return []
  return Object.values(apps).filter(
    (item) => item.installed && !item.connected && item.id !== 'deepseek' && item.id !== 'loop'
  )
}
