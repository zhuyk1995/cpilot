import type { LocalAppState, LocalTargetId } from './local'

/** DeepSeek / Loop / AIGC Studio 的模型与密钥在应用内填写，CPilot 不代写 */
export const SELF_MANAGED_TARGETS: LocalTargetId[] = ['deepseek', 'loop', 'aigc-studio']

export interface ProvisionScope {
  /** 只处理这一个应用（安装完成后用） */
  only?: LocalTargetId
  /** 已接入也重写（用户主动点「应用生效」时用） */
  force?: boolean
}

/**
 * 登录即用的筛选规则：只补「已安装但还没接入」的应用。
 * 已接入的默认不动，避免每次启动把用户自己改过的配置覆盖回去。
 */
export function needsProvision(state: LocalAppState, scope: ProvisionScope = {}): boolean {
  if (!state.installed) return false
  if (SELF_MANAGED_TARGETS.includes(state.id)) return false
  if (scope.only && state.id !== scope.only) return false
  if (!scope.force && state.connected) return false
  return true
}
