/**
 * 登录即用：把平台下发的地址 + 主 Key 写进本机已安装的应用。
 *
 * 与详情页手工接入共用 writeAccess（备份 → 原子写 → 回读校验），
 * 只补「已安装但还没接入」的应用，已接入的一律不动，
 * 避免每次启动都把用户自己改过的配置覆盖回去。
 */
import type { LocalTargetId } from '../../shared/local'
import type { ModelCatalog } from '../../shared/api'
import { errorText, type ErrorCode } from '../../shared/errors.ts'
import { needsProvision } from '../../shared/provision.ts'
import type { SecretCipher } from '../auth/store'
import { writeAccess } from './access.ts'
import { detectLocal } from './detect.ts'
import { readGateway } from './gateway.ts'
import { appendModelPrefLog } from './model-pref-log.ts'
import { planModelFor } from './model-preference.ts'
import { readPrefs, recordModelWrite } from './prefs.ts'
import { readApiKey } from './vault.ts'

export interface AutoProvisionResult {
  /** 本次需要处理的应用数 */
  total: number
  okCount: number
  applied: string[]
  failed: Array<{ label: string; code: ErrorCode; message: string }>
  /** 给界面的一句话；不需要提示时为空串 */
  message: string
  /**
   * 配置已写入、但应用正在运行、需要重启才生效的应用。
   * 密钥轮换后必须告诉用户「哪些要重启」，笼统说「部分应用」等于没说。
   */
  needsRestart?: string[]
  /** 配置本来就是最新、没有任何字节变化的那些应用（界面上不该再提重启） */
  unchanged?: string[]
  /** 跳过原因，仅用于日志 */
  skipped?: 'no-base-url' | 'no-key' | 'nothing-to-do'
}

export interface AutoProvisionOptions {
  /** 只处理这一个应用（安装完成后用） */
  only?: LocalTargetId
  /** 已接入也重写（用户主动点「应用生效」时用） */
  force?: boolean
  /** 已探测报告可复用，省一次 PowerShell 查询 */
  report?: Awaited<ReturnType<typeof detectLocal>>
  /** 平台模型目录：由调用方取一次传进来，避免每个目标各打一次接口 */
  catalog?: ModelCatalog | null
}

/**
 * 幂等：已接入的应用默认跳过；无地址 / 无密钥时静默返回，不抛错。
 */
export async function autoProvisionInstalled(
  userDataDir: string,
  cipher: SecretCipher,
  options: AutoProvisionOptions = {}
): Promise<AutoProvisionResult> {
  const empty = (skipped: AutoProvisionResult['skipped']): AutoProvisionResult => ({
    total: 0,
    okCount: 0,
    applied: [],
    failed: [],
    message: '',
    skipped
  })

  const gateway = await readGateway(userDataDir)
  if (!gateway.baseUrl.trim()) return empty('no-base-url')

  const token = await readApiKey(userDataDir, cipher)
  if (!token) return empty('no-key')

  const report = options.report ?? (await detectLocal(false, userDataDir))
  const targets = report.apps.filter((item) => needsProvision(item, options))

  if (targets.length === 0) return empty('nothing-to-do')

  const applied: string[] = []
  const failed: Array<{ label: string; code: ErrorCode; message: string }> = []
  const needsRestart: string[] = []
  const unchanged: string[] = []

  const prefs = await readPrefs(userDataDir)
  const catalog = options.catalog ?? null

  for (const target of targets) {
    // 选了偏好就完全由偏好决定（包括决定不写）；没选才沿用全局默认模型
    const plan = planModelFor({
      prefs,
      targetId: target.id,
      currentModel: target.model,
      catalog
    })
    const model = prefs.modelPreference ? plan.model : (gateway.model || undefined)
    const at = new Date().toISOString()
    try {
      const result = await writeAccess(
        {
          targetId: target.id,
          baseUrl: gateway.baseUrl,
          token,
          ...(model ? { model } : {})
        },
        { userDataDir }
      )
      if (result.ok) {
        applied.push(target.label)
        // 配置真的改了、而进程在跑：新配置要重启才读到。
        // 幂等命中（changed=false）不算改动，不必让用户为一次空写重启应用。
        if (result.changed === false) unchanged.push(target.label)
        else if (target.running) needsRestart.push(target.label)
        if (model) await recordModelWrite(userDataDir, target.id, model, at)
      } else {
        const code = result.code ?? 'write_failed'
        failed.push({ label: target.label, code, message: errorText(code) })
      }
      await appendModelPrefLog(userDataDir, {
        at,
        event: result.ok ? 'write_ok' : 'write_failed',
        target: target.id,
        ...(plan.preference ? { preference: plan.preference } : {}),
        ...(model ? { model } : {}),
        ...(result.ok ? {} : { code: result.code ?? 'write_failed' })
      })
    } catch {
      failed.push({ label: target.label, code: 'write_failed', message: errorText('write_failed') })
      await appendModelPrefLog(userDataDir, {
        at,
        event: 'write_failed',
        target: target.id,
        ...(plan.preference ? { preference: plan.preference } : {}),
        ...(model ? { model } : {}),
        code: 'write_failed'
      })
    }
  }

  // 全部命中「值没变」时说清是「本来就是最新」：否则用户会以为是刚写的，
  // 回头看到应用里没变化，又以为是没生效
  const allUnchanged = applied.length > 0 && unchanged.length === applied.length
  const message =
    failed.length === 0
      ? allUnchanged
        ? `${applied.length} 个应用的配置本来就是最新的，不需要重启`
        : `已自动配置好 ${applied.length} 个应用，可以直接打开使用`
      : `已配置好 ${applied.length} 个，${failed
          .map((item) => item.label)
          .join('、')} 暂时没配置成功，请稍后重试`

  return {
    total: targets.length,
    okCount: applied.length,
    applied,
    failed,
    message,
    ...(needsRestart.length > 0 ? { needsRestart } : {}),
    ...(unchanged.length > 0 ? { unchanged } : {})
  }
}
