/**
 * 更新源地址：统一在这里定义与迁移，避免地址散落在主进程、清单、脚本、文档里各写一份。
 *
 * 背景：原下载源是境外 IP 上的明文 HTTP（47.87.66.98:3000），实测仅 ~6 KB/s，
 * 118MB 安装包要跑 1.5–2 小时。现切到国内 HTTPS 静态目录：
 *   https://share.callfansai.com/cpilot/
 * 清单与安装包同目录，实测 ~5 MB/s，且 HTTPS 自带传输完整性校验。
 *
 * 兼容两类存量数据，都不需要用户重装或手改文件：
 *   1) 已装用户 resources/update-feed.txt 里仍是旧地址 → migrateFeedUrl 自动迁移；
 *   2) 服务端 latest.json 里 assets[].url 仍指向旧地址 → alignAssetUrl 改到清单同目录。
 *
 * 只按 host 精确匹配旧源，自定义域名、本地联调地址一律不动。
 */

/** 国内更新源清单地址；换源只改这一处（或打包后改 resources/update-feed.txt） */
export const UPDATE_FEED_URL = 'https://share.callfansai.com/cpilot/latest.json'

/** 旧慢源 hostname 白名单 */
const LEGACY_HOSTS = new Set(['47.87.66.98'])

export function isLegacySource(url: string): boolean {
  if (!url) return false
  try {
    return LEGACY_HOSTS.has(new URL(url).hostname)
  } catch {
    // URL 不完整时退回文本匹配，保证 /release/cpilot/xxx 这类拼接串也能识别
    return /^https?:\/\/47\.87\.66\.98(?::\d+)?\//i.test(url)
  }
}

/**
 * 把仍指向旧慢源的清单地址迁到国内源。
 * 环境变量是运维的显式意图，调用方需自行决定是否跳过迁移。
 */
export function migrateFeedUrl(url: string): string {
  return isLegacySource(url) ? UPDATE_FEED_URL : url
}

export interface AssetAlignment {
  url: string
  /** 是否被改到国内源；true 时调用方应丢弃清单里旧的 size/sha256 */
  rewritten: boolean
}

/**
 * 清单里 assets[].url 若仍指向旧慢源，改到「清单所在目录 + 同名文件」。
 * 目录由 feedUrl 推导，所以换清单地址就能自动换下载源，不必再改服务端清单。
 */
export function alignAssetUrl(assetUrl: string, feedUrl: string): AssetAlignment {
  if (!isLegacySource(assetUrl)) return { url: assetUrl, rewritten: false }

  const name = assetUrl.replace(/[?#].*$/, '').split('/').filter(Boolean).pop()
  if (!name) return { url: assetUrl, rewritten: false }

  let dir: string
  try {
    // feedUrl 本身可能还是旧地址（环境变量场景），先迁移再取目录
    const base = new URL(migrateFeedUrl(feedUrl))
    base.pathname = base.pathname.replace(/[^/]*$/, '')
    base.search = ''
    base.hash = ''
    dir = base.href
  } catch {
    dir = UPDATE_FEED_URL.replace(/[^/]*$/, '')
  }

  return { url: new URL(name, dir).href, rewritten: true }
}
