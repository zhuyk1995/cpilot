/**
 * GitHub Releases 的版本检查：Loop 走平台目录列表，AIGC Studio 走 GitHub API。
 * 解析逻辑保持纯函数，网络失败时调用方沿用 apps.json 里写死的版本与直链。
 */
import { isNewerVersion } from '../../shared/update.ts'

export interface GithubRelease {
  version: string
  fileName: string
  downloadUrl: string
}

/**
 * 从 /releases/latest 的响应里挑出符合 assetPattern 的 Windows 安装包。
 * tag 形如 v0.4.42，只取三段版本号；没有匹配资源时返回 undefined。
 */
export function parseGithubRelease(payload: unknown, assetPattern: RegExp): GithubRelease | undefined {
  if (!payload || typeof payload !== 'object') return undefined
  const body = payload as { tag_name?: unknown; assets?: unknown }
  const tag = typeof body.tag_name === 'string' ? body.tag_name : ''
  const version = /(\d+\.\d+\.\d+)/.exec(tag)?.[1]
  if (!version || !Array.isArray(body.assets)) return undefined

  for (const item of body.assets) {
    if (!item || typeof item !== 'object') continue
    const asset = item as { name?: unknown; browser_download_url?: unknown }
    if (typeof asset.name !== 'string' || typeof asset.browser_download_url !== 'string') continue
    if (!assetPattern.test(asset.name)) continue
    return { version, fileName: asset.name, downloadUrl: asset.browser_download_url }
  }
  return undefined
}

/** 选版本最大的 release（latest 端点偶尔会指向预发布，这里再兜一层比较） */
export function pickNewestGithubRelease(
  payloads: unknown[],
  assetPattern: RegExp
): GithubRelease | undefined {
  let best: GithubRelease | undefined
  for (const payload of payloads) {
    const release = parseGithubRelease(payload, assetPattern)
    if (release && (!best || isNewerVersion(release.version, best.version))) best = release
  }
  return best
}

let liveLookupEnabled = true
/** 单测里关掉网络，避免依赖外网 */
export function setGithubFeedEnabled(enabled: boolean): void {
  liveLookupEnabled = enabled
}

export async function fetchLatestGithubRelease(
  owner: string,
  repo: string,
  assetPattern: RegExp,
  fetchImpl: typeof fetch = fetch
): Promise<GithubRelease | undefined> {
  if (!liveLookupEnabled) return undefined
  try {
    const response = await fetchImpl(
      `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
      {
        signal: AbortSignal.timeout(6000),
        headers: { accept: 'application/vnd.github+json' }
      }
    )
    if (!response.ok) return undefined
    return parseGithubRelease(await response.json(), assetPattern)
  } catch {
    return undefined
  }
}
