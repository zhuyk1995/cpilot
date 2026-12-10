/**
 * GitHub Releases 的版本检查：Loop 走平台目录列表，AIGC Studio 走 GitHub API。
 * 解析逻辑保持纯函数，网络失败时调用方沿用 apps.json 里写死的版本与直链。
 *
 * 平台：一次 release 里通常同时挂着 win / mac(arm64, x64) / linux 的包，
 * 早先的实现用 `-win-x64\.exe$` 写死正则，macOS 上就会把 Windows 包装下来。
 * 现在统一交给 platform 模块按平台 + 架构筛，格式偏好 dmg > pkg > zip。
 */
import { isNewerVersion } from '../../shared/update.ts'
import { currentEnv, pickBestAsset, type TargetEnv } from './platform.ts'

export interface GithubRelease {
  version: string
  fileName: string
  downloadUrl: string
  /** GitHub 会返回资产摘要（`sha256:<hex>`），有就带上，下载后可校验 */
  sha256?: string
  sizeHint?: string
}

export type AssetFilter = RegExp | ((fileName: string) => boolean)

interface RawAsset {
  name: string
  url: string
  sha256?: string
  sizeHint?: string
}

/** `约 138MB`：给磁盘预检与界面提示用，与清单里 sizeHint 的写法保持一致 */
const sizeHintOf = (bytes: unknown): string | undefined => {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return undefined
  return `约 ${Math.round(value / 1024 ** 2)}MB`
}

function matches(filter: AssetFilter, name: string): boolean {
  return filter instanceof RegExp ? filter.test(name) : filter(name)
}

function readAssets(payload: unknown): { version?: string; assets: RawAsset[] } {
  if (!payload || typeof payload !== 'object') return { assets: [] }
  const body = payload as { tag_name?: unknown; assets?: unknown }
  const tag = typeof body.tag_name === 'string' ? body.tag_name : ''
  const version = /(\d+\.\d+\.\d+)/.exec(tag)?.[1]

  const assets: RawAsset[] = []
  if (Array.isArray(body.assets)) {
    for (const item of body.assets) {
      if (!item || typeof item !== 'object') continue
      const asset = item as {
        name?: unknown
        browser_download_url?: unknown
        digest?: unknown
        size?: unknown
      }
      if (typeof asset.name !== 'string' || typeof asset.browser_download_url !== 'string') continue
      // digest 形如 `sha256:<64 位十六进制>`；其它算法（或老响应没有该字段）就不带摘要
      const digest = typeof asset.digest === 'string' ? asset.digest : ''
      const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(digest)?.[1]?.toLowerCase()
      assets.push({
        name: asset.name,
        url: asset.browser_download_url,
        sha256,
        sizeHint: sizeHintOf(asset.size)
      })
    }
  }
  return { version, assets }
}

/**
 * 从 /releases/latest 的响应里挑出符合 filter 的安装包。
 * tag 形如 v0.4.42，只取三段版本号；没有匹配资源时返回 undefined。
 */
export function parseGithubRelease(payload: unknown, filter: AssetFilter): GithubRelease | undefined {
  const { version, assets } = readAssets(payload)
  if (!version) return undefined

  for (const asset of assets) {
    if (!matches(filter, asset.name)) continue
    return {
      version,
      fileName: asset.name,
      downloadUrl: asset.url,
      sha256: asset.sha256,
      sizeHint: asset.sizeHint
    }
  }
  return undefined
}

/**
 * 按当前平台挑资产：先按平台/架构过滤，再按格式偏好排序。
 * macOS 上会拿到 `.dmg`，Windows 上会拿到 `.exe`，绝不会串。
 */
export function selectGithubAsset(payload: unknown, env: TargetEnv = currentEnv()): GithubRelease | undefined {
  const { version, assets } = readAssets(payload)
  if (!version || assets.length === 0) return undefined

  const best = pickBestAsset(
    assets.map((asset) => asset.name),
    env
  )
  if (!best) return undefined
  const hit = assets.find((asset) => asset.name === best)
  return hit
    ? {
        version,
        fileName: hit.name,
        downloadUrl: hit.url,
        sha256: hit.sha256,
        sizeHint: hit.sizeHint
      }
    : undefined
}

/** 选版本最大的 release（latest 端点偶尔会指向预发布，这里再兜一层比较） */
export function pickNewestGithubRelease(
  payloads: unknown[],
  filter: AssetFilter
): GithubRelease | undefined {
  let best: GithubRelease | undefined
  for (const payload of payloads) {
    const release = parseGithubRelease(payload, filter)
    if (release && (!best || isNewerVersion(release.version, best.version))) best = release
  }
  return best
}

let liveLookupEnabled = true
/** 单测里关掉网络，避免依赖外网 */
export function setGithubFeedEnabled(enabled: boolean): void {
  liveLookupEnabled = enabled
}

async function fetchLatestPayload(
  owner: string,
  repo: string,
  fetchImpl: typeof fetch
): Promise<unknown | undefined> {
  if (!liveLookupEnabled) return undefined
  try {
    const response = await fetchImpl(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, {
      signal: AbortSignal.timeout(6000),
      headers: { accept: 'application/vnd.github+json' }
    })
    if (!response.ok) return undefined
    return await response.json()
  } catch {
    return undefined
  }
}

/** 按文件名正则取（保留给需要特定资产的调用方） */
export async function fetchLatestGithubRelease(
  owner: string,
  repo: string,
  filter: AssetFilter,
  fetchImpl: typeof fetch = fetch
): Promise<GithubRelease | undefined> {
  const payload = await fetchLatestPayload(owner, repo, fetchImpl)
  return parseGithubRelease(payload, filter)
}

/** 按当前平台取：macOS 拿 dmg，Windows 拿 exe */
export async function fetchGithubAsset(
  owner: string,
  repo: string,
  env: TargetEnv = currentEnv(),
  fetchImpl: typeof fetch = fetch
): Promise<GithubRelease | undefined> {
  const payload = await fetchLatestPayload(owner, repo, fetchImpl)
  return selectGithubAsset(payload, env)
}
