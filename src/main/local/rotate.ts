/**
 * 主 Key 轮换编排。
 *
 * 为什么单独一个模块：这个流程有三步且顺序不可颠倒，任何一步失败都会让用户
 * 「旧 Key 已失效、新 Key 没落地」，属于把用户锁在门外的事故。分散在 IPC 处理函数里
 * 很难把每个失败分支写清，也没法单测。
 *
 * 顺序（不能改）：
 *   1. rotate 拿新 Key（这一步一成功，旧 Key 立即失效）
 *   2. 写 vault（本地必须先把新 Key 存下来）
 *   3. 重写各应用配置（此时才允许碰用户的配置文件）
 *
 * 关键失败分支：
 *   - rotate 失败 → 什么都没变，安全
 *   - rotate 成功但没拿到明文 → 补一次 reveal。补失败则新 Key 无法落地，
 *     必须明确告诉用户「密钥已轮换但本地没存下，请重新登录取回」，
 *     不能只报「轮换失败」——旧 Key 已经不能用了，用户需要知道真实状态
 *   - rotate + 写 vault 成功但重写应用失败 → 密钥已换，应用里是旧的；
 *     此时不回滚（回滚不了，旧 Key 已失效），只报告哪些应用需要手动处理
 */

import type { LocalTargetId } from '../../shared/local'
import type { ApiClientOptions } from '../api/client.ts'
import { revealApiKey, rotateApiKey, type ApiKeyField } from '../api/api-key.ts'
import type { SecretCipher } from '../auth/store.ts'
import type { AutoProvisionResult } from './autoprovision.ts'
import { readGateway } from './gateway.ts'
import { writeApiKey, type VaultStatus } from './vault.ts'

export interface RotateOutcome {
  ok: boolean
  /** 统一错误码 */
  code?: string
  /** 给用户看的一句话 */
  message?: string
  /** 轮换后的密钥尾号 */
  hint?: string
  /** 旧密钥尾号，用于告诉用户「从 xxxx 换成了 yyyy」 */
  previousHint?: string
  /** rotate 直接给了明文，还是靠补一次 reveal 才拿到 */
  source?: 'rotate' | 'reveal'
  /** 成功重写配置的应用 */
  applied?: string[]
  /** 写配置失败的应用 */
  failed?: Array<{ label: string; message: string }>
  /** 配置已更新但进程在跑、需要重启才生效的应用 */
  needsRestart?: string[]
  /**
   * 密钥已轮换但本地没能存下新 Key（rotate 成功 + 取明文失败）。
   * 界面必须显著提示：这不是「没轮换」，而是「轮换了但本机丢了」。
   */
  keyLost?: boolean
}

export interface RotateDeps {
  userDataDir: string
  cipher: SecretCipher
  client: ApiClientOptions
  /** 取当前访问令牌；失败说明登录态不可用，直接返回 */
  currentToken: () => Promise<{ ok: boolean; token?: string; code?: string }>
  /**
   * 轮换后重写配置。
   *
   * 用注入而不是直接 import autoProvisionInstalled：那条链路间接依赖 electron
   * （detect → launch → electron.shell），一旦直接引进来，这个模块就没法在
   * 纯 node 环境下单测，而它恰恰是「顺序错了会把用户锁在门外」的模块。
   */
  provision: (
    userDataDir: string,
    cipher: SecretCipher,
    options: { force?: boolean }
  ) => Promise<AutoProvisionResult>
}

/** 只留首尾，日志里绝不出现完整密钥 */
function maskKey(key: string): string {
  if (key.length <= 8) return '***'
  return `${key.slice(0, 4)}***${key.slice(-4)}`
}

export async function rotatePrimaryKey(deps: RotateDeps): Promise<RotateOutcome> {
  const access = await deps.currentToken()
  if (!access.ok || !access.token) {
    return { ok: false, code: access.code ?? 'auth_required', message: '需要重新登录后才能轮换密钥' }
  }

  const gateway = await readGateway(deps.userDataDir)
  if (!gateway.baseUrl.trim()) {
    return { ok: false, code: 'missing_settings', message: '还没有可用的服务地址，请先完成配置' }
  }

  // ── 第 1 步：rotate（一成功，旧 Key 立即失效）
  let rotated
  try {
    rotated = await rotateApiKey(deps.client, access.token)
  } catch (error) {
    const code = (error as { code?: string }).code
    const detail = error instanceof Error ? error.message : String(error)
    deps.client.logger?.(`rotate failed code=${code ?? '-'} ${detail}`)
    // 429 单独说，因为用户连点很容易撞上 10 次/分钟的限制
    if (code === 'rate_limited') {
      return {
        ok: false,
        code: 'rate_limited',
        message: '轮换太频繁了，请等一分钟后再试（每分钟最多 10 次）'
      }
    }
    return { ok: false, code: code ?? 'unknown', message: '轮换没有成功，原密钥仍然可用' }
  }

  // ── 第 2 步：拿到新明文。rotate 可能只给 hint，那就补一次 reveal
  let newKey = rotated.key
  let source: 'rotate' | 'reveal' = 'rotate'
  let field: ApiKeyField | undefined = rotated.field

  if (!newKey) {
    deps.client.logger?.(`rotate returned no plaintext keys=${rotated.seen.join(',') || '-'}, revealing`)
    try {
      const revealed = await revealApiKey(deps.client, access.token)
      if (revealed.key) {
        newKey = revealed.key
        field = revealed.field
        source = 'reveal'
      }
    } catch (error) {
      deps.client.logger?.(
        `reveal after rotate failed ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  if (!newKey) {
    // 最坏的中间态：旧 Key 已失效，新 Key 拿不到
    deps.client.logger?.(`rotate lost key, rotate-keys=${rotated.seen.join(',') || '-'}`)
    return {
      ok: false,
      code: 'key_unavailable',
      keyLost: true,
      message:
        '密钥已轮换，但没能取回新密钥。旧密钥已失效，请重新登录以取回新密钥；在此之前各应用会无法使用。',
      ...(rotated.hint ? { hint: rotated.hint } : {})
    }
  }

  // ── 第 3 步：写 vault（必须先落地，再动应用配置）
  let written: VaultStatus
  try {
    written = await writeApiKey(deps.userDataDir, deps.cipher, newKey)
  } catch (error) {
    deps.client.logger?.(
      `rotate write vault failed ${error instanceof Error ? error.message : String(error)}`
    )
    return {
      ok: false,
      code: 'vault_write_failed',
      keyLost: true,
      message:
        '密钥已轮换，但没能保存到本机。旧密钥已失效，请重新登录以取回新密钥；在此之前各应用会无法使用。',
      ...(rotated.hint ? { hint: rotated.hint } : {})
    }
  }

  deps.client.logger?.(
    `rotate ok source=${source} field=${field ?? '-'} key=${maskKey(newKey)} hint=${written.hint}`
  )

  // ── 第 4 步：重写所有已安装应用的配置（force：已接入的也要覆盖）
  const result = await deps.provision(deps.userDataDir, deps.cipher, { force: true })

  return {
    ok: true,
    hint: written.hint,
    source,
    applied: result.applied,
    failed: result.failed.map((item) => ({ label: item.label, message: item.message })),
    needsRestart: result.needsRestart ?? []
  }
}

/** 供 IPC 层复用的「哪些应用在跑」判定：只取需要重启的 */
export function pickNeedsRestart(
  apps: Array<{ label: string; running?: boolean }>,
  appliedLabels: string[]
): string[] {
  const applied = new Set(appliedLabels)
  return apps.filter((app) => app.running && applied.has(app.label)).map((app) => app.label)
}

export type { LocalTargetId }
