import { cpSync, existsSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

/**
 * 品牌改名（CPilot → Onekit）后 Electron 的 userData 目录跟着改名。
 * 首次启动把旧目录复制过来（登录态、vault、备份清单、偏好都在里面）；
 * 旧目录保留，用户确认新版可用后自行删除即可。
 *
 * 只复制、不移动，且可重入：
 *   - Electron 在启动早期就会建好新的 userData 目录，所以不能靠「目录存在」判断迁移过；
 *   - 用 `.onekit-migrated` 标记完成，`force: false` 让重试只补缺，不覆盖新版本已经写下的文件；
 *   - 旧版本可能正在运行并锁住 Cache，这类易锁目录直接跳过（新版本会自己重建）。
 */
const VOLATILE: Record<string, true> = {
  Cache: true,
  'Code Cache': true,
  GPUCache: true,
  DawnCache: true,
  GraphiteDawnCache: true,
  ShaderCache: true,
  GrShaderCache: true,
  blob_storage: true,
  CacheStorage: true,
  SingletonLock: true,
  SingletonCookie: true,
  SingletonSocket: true
}

const MARKER = '.onekit-migrated'

export function migrateLegacyUserData(
  appData: string,
  log: (message: string, detail?: unknown) => void = () => undefined
): string | undefined {
  const current = join(appData, 'Onekit')
  const marker = join(current, MARKER)
  if (existsSync(marker)) return undefined
  for (const name of ['CPilot', 'cpilot']) {
    const legacy = join(appData, name)
    if (!existsSync(legacy)) continue
    try {
      cpSync(legacy, current, {
        recursive: true,
        force: false,
        errorOnExist: false,
        filter: (source) => !VOLATILE[basename(source)]
      })
      writeFileSync(marker, `${new Date().toISOString()}\n`)
      log('userData migrated', { from: legacy, to: current })
    } catch (error) {
      // 留待下次启动重试：已复制的文件不会被覆盖，缺的部分继续补
      log('userData migration failed', String(error))
    }
    return legacy
  }
  return undefined
}
