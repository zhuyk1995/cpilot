/**
 * Loop 的版本检查：分发目录没有 latest.json，只有一份 nginx 目录列表，
 * 所以从文件名里解析最新版本与下载地址。解析逻辑是纯函数，便于单测。
 *
 * 目录长这样：
 *   <li><a href='Loop_0.1.22_windows_x64-setup.exe'>Loop&#0095;0&#0046;1&#0046;22...</a></li>
 * 注意 href 里的文件名是明文，显示文本里可能有 HTML 实体，因此只从 href 取。
 *
 * 平台：早期正则写死 `_windows_x64-setup.exe`，macOS 上即使目录里以后放了
 * `.dmg` 也认不出来，还会退回清单里那条 Windows 直链。现在改成
 * 「解析出所有平台的包 → 按当前平台筛」，mac 包上线当天就能自动认到，
 * 不需要改代码；而当前没有 mac 包时，macOS 上会如实返回 undefined。
 */
import { LOOP_DOWNLOAD_DIR } from '../local/targets.ts'
import { isNewerVersion } from '../../shared/update.ts'
import { currentEnv, pickBestAsset, type TargetEnv } from './platform.ts'

export interface LoopRelease {
  version: string
  fileName: string
  downloadUrl: string
}

/** Loop 的安装包：`Loop_<版本>_<平台标识>.<扩展名>`，平台标识交给 platform 模块判定 */
const LOOP_FILE = /^Loop_(\d+\.\d+\.\d+(?:[-+][\w.]+)?)_([^/]+)$/i
const INSTALLER_EXT = /\.(exe|msi|msix|appx|dmg|pkg|zip|appimage|deb)$/i

/** 目录里的全部安装包，按版本分组 */
function collectPacks(
  html: string,
  baseUrl: string
): Map<string, Array<{ fileName: string; url: string }>> {
  const hrefs = /href\s*=\s*['"]([^'"]+)['"]/gi
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  const byVersion = new Map<string, Array<{ fileName: string; url: string }>>()

  let match: RegExpExecArray | null
  while ((match = hrefs.exec(html)) !== null) {
    const raw = match[1].split(/[?#]/)[0]
    const fileName = decodeURIComponent(raw).split('/').pop() ?? ''
    if (!INSTALLER_EXT.test(fileName)) continue

    const parsed = LOOP_FILE.exec(fileName)
    if (!parsed) continue

    const list = byVersion.get(parsed[1]) ?? []
    list.push({ fileName, url: `${base}${encodeURIComponent(fileName)}` })
    byVersion.set(parsed[1], list)
  }
  return byVersion
}

/**
 * 从目录 HTML 里解析出当前平台可用的最新安装包。
 *
 * 先按版本号从高到低，再在该版本内按格式优先级（dmg > exe > zip）挑一个。
 * 目录里只有别的平台的包时返回 undefined —— 调用方据此显示「暂无本平台安装包」，
 * 绝不能拿 Windows 的包顶上。
 */
export function parseLoopDirectory(
  html: string,
  baseUrl = LOOP_DOWNLOAD_DIR,
  env: TargetEnv = currentEnv()
): LoopRelease | undefined {
  const byVersion = collectPacks(html, baseUrl)
  const versions = [...byVersion.keys()].sort((a, b) => (isNewerVersion(a, b) ? -1 : 1))

  for (const version of versions) {
    const packs = byVersion.get(version) ?? []
    const best = pickBestAsset(
      packs.map((pack) => pack.fileName),
      env
    )
    if (!best) continue
    const hit = packs.find((pack) => pack.fileName === best)
    if (hit) return { version, fileName: hit.fileName, downloadUrl: hit.url }
  }
  return undefined
}

/** 测试里显式关掉网络查询，避免单测依赖外网 */
let liveLookupEnabled = true
export function setLoopFeedEnabled(enabled: boolean): void {
  liveLookupEnabled = enabled
}

/** 拉目录页；网络失败返回 undefined，调用方保留清单里写死的版本 */
export async function fetchLatestLoopRelease(
  env: TargetEnv = currentEnv(),
  fetchImpl: typeof fetch = fetch
): Promise<LoopRelease | undefined> {
  if (!liveLookupEnabled) return undefined
  try {
    // HFS 默认返回 JS 渲染的壳页面，?get=basic 才是带文件名的静态目录页
    const response = await fetchImpl(`${LOOP_DOWNLOAD_DIR}?get=basic`, {
      signal: AbortSignal.timeout(6000)
    })
    if (!response.ok) return undefined
    return parseLoopDirectory(await response.text(), LOOP_DOWNLOAD_DIR, env)
  } catch {
    return undefined
  }
}
