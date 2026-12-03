import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { clearAgentState } from './local/agent-state'
import { planUninstall, revertForUninstall } from './local/uninstall-plan'
import { log } from './logger'

/**
 * 卸载 CPilot 自身：**先还原 agent 配置，再删密钥，最后拉起卸载程序**。
 *
 * 顺序是硬约束（见 docs/03 §4）：先删应用文件会让备份与 manifest 一起消失，
 * 用户配置里就会残留指向死密钥的 env，重装后串号或直接起不来。
 *
 * 任一目标还原失败即中止：宁可留着 CPilot 让用户重试，也不带着半截配置卸载。
 */
export type { UninstallPlan, UninstallPlanItem } from './local/uninstall-plan'
export { planUninstall } from './local/uninstall-plan'

import { errorText, type ErrorCode } from '../shared/errors'

export interface UninstallResult {
  ok: boolean
  code?: ErrorCode
  detail?: string
  reverted: string[]
  failed: string[]
  /** 被清掉的本地状态文件（密钥 / 会话 / 网关默认值 / 旧版接入档案） */
  cleaned: string[]
  message?: string
  launched?: boolean
}

/** NSIS 卸载器与主程序同目录；便携版/开发环境没有，需要如实告知 */
export function locateUninstaller(): string | undefined {
  if (!app.isPackaged) return undefined

  const exeDir = dirname(app.getPath('exe'))
  const productName = app.getName()
  const candidates = [
    join(exeDir, `Uninstall ${productName}.exe`),
    join(exeDir, 'Uninstall.exe'),
    join(exeDir, 'Uninstall CPilot.exe')
  ]
  return candidates.find((path) => existsSync(path))
}

export async function uninstallCpilot(options: { userDataDir: string }): Promise<UninstallResult> {
  const plan = await planUninstall(options.userDataDir)
  if (plan.corrupt) {
    return {
      ok: false,
      reverted: [],
      failed: [],
      cleaned: [],
      code: 'uninstall_blocked',
      message: errorText('uninstall_blocked')
    }
  }

  // 先确认卸载器存在，再动配置：开发环境/便携版没有卸载器时不该把用户配置先还原掉
  const uninstaller = locateUninstaller()
  if (!uninstaller) {
    return {
      ok: false,
      reverted: [],
      failed: [],
      cleaned: [],
      code: 'launcher_missing',
      message: errorText('launcher_missing')
    }
  }

  const { reverted, failed, failures } = await revertForUninstall(options.userDataDir)
  log('uninstall', 'revert summary', `ok=${reverted.join(',')}`, `failed=${failed.join(',')}`)

  if (failed.length > 0) {
    return {
      ok: false,
      reverted,
      failed,
      cleaned: [],
      code: 'uninstall_blocked',
      detail: failures.join('; '),
      message: errorText('uninstall_blocked')
    }
  }

  // 清 CPilot 自己的 agent 参数：密钥、会话、网关默认值、旧版接入档案
  const cleaned = await clearAgentState(options.userDataDir)
  log('uninstall', 'state cleared', cleaned.removed.join(',') || 'none')

  try {
    spawn(uninstaller, [], { detached: true, stdio: 'ignore' }).unref()
    log('uninstall', 'spawned', uninstaller, `reverted=${reverted.join(',')}`)
    return {
      ok: true,
      reverted,
      failed,
      cleaned: cleaned.removed,
      launched: true,
      message:
        `已还原 ${reverted.length} 项接入配置` +
        `${cleaned.removed.length ? `，清理本地密钥与接入参数 ${cleaned.removed.length} 项` : ''}` +
        '，卸载程序已启动'
    }
  } catch (error) {
    return {
      ok: false,
      reverted,
      failed,
      cleaned: cleaned.removed,
      code: 'uninstall_failed',
      detail: error instanceof Error ? error.message : String(error),
      message: errorText('uninstall_failed')
    }
  }
}
