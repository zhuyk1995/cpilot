import { cpSync, existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 品牌改名（CPilot → Onekit）后 Electron 的 userData 目录跟着改名。
 * 首次启动把旧目录整体复制过来（登录态、vault、备份清单、偏好都在里面）；
 * 旧目录保留，用户确认新版可用后自行删除即可。
 *
 * 只复制、不移动：迁移失败或用户回退旧版本时，旧目录仍然完整可用。
 * 返回迁移来源路径；没有可迁移的旧目录时返回 undefined。
 */
export function migrateLegacyUserData(
  appData: string,
  log: (message: string, detail?: unknown) => void = () => undefined
): string | undefined {
  const current = join(appData, 'Onekit')
  if (existsSync(current)) return undefined
  for (const name of ['CPilot', 'cpilot']) {
    const legacy = join(appData, name)
    if (!existsSync(legacy)) continue
    try {
      cpSync(legacy, current, { recursive: true })
      log('userData migrated', { from: legacy, to: current })
    } catch (error) {
      log('userData migration failed', String(error))
    }
    return legacy
  }
  return undefined
}
