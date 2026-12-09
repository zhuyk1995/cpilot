/**
 * 版本源：默认读 Gitee Release，可选走平台代理/静态清单。
 *
 * 为什么两种：
 *   1. 公共仓库 → 直接 GET /repos/{owner}/{repo}/releases/latest 匿名可读，零服务端成本；
 *   2. 私有/企业不公开仓库 → 匿名一定 404，此时把 `CPILOT_UPDATE_FEED` 指向平台侧的
 *      只读清单（服务端持 token 转发），桌面端就不需要内嵌任何令牌。
 *
 * 只做「读」，不缓存到磁盘；缓存由上层 updater 负责，避免这里出现隐式状态。
 */

import { errorText } from '../../shared/errors.ts'
import { parseVersion, type UpdateAsset, type UpdateErrorCode, type UpdateRelease } from '../../shared/update.ts'
import { alignAssetUrl } from './source.ts'

/** 平台代理清单：字段对齐 UpdateRelease，assets 的 url 必须是可直接下载的地址 */
export interface UpdateManifest {
  version: string
  tag?: string
  title?: string
  notes?: string
  publishedAt?: string
  pageUrl?: string
  assets: Array<{
    name: string
    url: string
    size?: number
    platform?: UpdateAsset['platform']
    sha256?: string
  }>
}

export interface FeedConfig {
  /** https://gitee.com/api/v5 */
  apiBase: string
  owner: string
  repo: string
  /** 私有库必填；公共库留空 */
  token?: string
  /** 优先级最高：平台代理或静态 JSON 地址 */
  manifestUrl?: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
  /** 只记「目标 + 状态 + 耗时」，不记 token */
  logger?: (line: string) => void
}

export interface FeedResult {
  ok: boolean
  code?: UpdateErrorCode
  message?: string
  release?: UpdateRelease
}

export function inferPlatform(name: string): UpdateAsset['platform'] {
  const lower = name.toLowerCase()
  if (lower.endsWith('.exe') || lower.endsWith('.msi')) return 'win32'
  if (lower.endsWith('.dmg') || lower.endsWith('.pkg')) return 'darwin'
  if (lower.endsWith('.appimage') || lower.endsWith('.deb') || lower.endsWith('.rpm')) return 'linux'
  return undefined
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** Gitee Release → UpdateRelease；字段名是下划线风格 */
export function normalizeGiteeRelease(body: unknown): UpdateRelease | null {
  if (!body || typeof body !== 'object') return null
  const raw = body as Record<string, unknown>
  const tag = asString(raw.tag_name) || asString(raw.tag) || asString(raw.name)
  const version = tag.replace(/^[vV]/, '')
  if (!parseVersion(version)) return null

  const assets: UpdateAsset[] = Array.isArray(raw.assets)
    ? raw.assets
        .map((item): UpdateAsset | null => {
          const asset = item as Record<string, unknown>
          const name = asString(asset.name)
          const url = asString(asset.browser_download_url) || asString(asset.url)
          if (!name || !url) return null
          return { name, url, size: asNumber(asset.size), platform: inferPlatform(name) }
        })
        .filter((item): item is UpdateAsset => item !== null)
    : []

  return {
    version,
    tag,
    title: asString(raw.name) || tag,
    notes: asString(raw.body),
    publishedAt: asString(raw.published_at) || asString(raw.created_at),
    pageUrl: asString(raw.html_url),
    assets
  }
}

/** 平台代理清单 → UpdateRelease */
export function normalizeManifest(body: unknown): UpdateRelease | null {
  if (!body || typeof body !== 'object') return null
  const raw = body as Partial<UpdateManifest>
  const version = asString(raw.version).replace(/^[vV]/, '')
  if (!parseVersion(version)) return null
  if (!Array.isArray(raw.assets)) return null

  const assets: UpdateAsset[] = raw.assets
    .map((item): UpdateAsset | null => {
      const name = asString(item?.name)
      const url = asString(item?.url)
      if (!name || !url) return null
      return {
        name,
        url,
        size: asNumber(item?.size),
        platform: item?.platform ?? inferPlatform(name),
        sha256: asString(item?.sha256) || undefined
      }
    })
    .filter((item): item is UpdateAsset => item !== null)

  return {
    version,
    tag: asString(raw.tag) || `v${version}`,
    title: asString(raw.title) || `CPilot ${version}`,
    notes: asString(raw.notes),
    publishedAt: asString(raw.publishedAt),
    pageUrl: asString(raw.pageUrl),
    assets
  }
}

/**
 * 把清单里仍指向旧慢源的下载地址改到国内源同目录。
 *
 * 跨源后文件名不变，但服务端旧清单里的 size/sha256 描述的是**另一个老包**，
 * 直接沿用会误判「安装包不完整 / 校验失败」。所以命中迁移时丢弃这两个值：
 * 长度交给响应头 Content-Length 校验，完整性由 HTTPS 传输保证。
 *
 * 这是过渡期兜底；服务端换成与新包一致的 latest.json 后就不会再命中。
 */
export function alignManifestAssets(release: UpdateRelease, feedUrl: string): UpdateRelease {
  let changed = false
  const assets = release.assets.map((asset): UpdateAsset => {
    const aligned = alignAssetUrl(asset.url, feedUrl)
    if (!aligned.rewritten) return asset
    changed = true
    return { ...asset, url: aligned.url, size: 0, sha256: undefined }
  })
  return changed ? { ...release, assets } : release
}

function mapStatus(status: number): UpdateErrorCode {
  if (status === 401 || status === 403) return 'update_denied'
  if (status === 404) return 'not_found'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'server_error'
  return 'update_check_failed'
}

/** 拉取最新发布；网络/权限/结构问题都转成 code，不抛异常 */
export async function fetchLatestRelease(config: FeedConfig): Promise<FeedResult> {
  const doFetch = config.fetchImpl ?? fetch
  const timeoutMs = config.timeoutMs ?? 10_000
  const target = config.manifestUrl
    ? config.manifestUrl
    : `${config.apiBase.replace(/\/$/, '')}/repos/${config.owner}/${config.repo}/releases/latest`
  const safeTarget = config.manifestUrl ? 'manifest' : `${config.owner}/${config.repo}`
  const startedAt = Date.now()
  const emit = (status: number, result: string): void => {
    config.logger?.(`GET ${safeTarget} ${status} ${Date.now() - startedAt}ms ${result}`)
  }

  const headers: Record<string, string> = { Accept: 'application/json' }
  // 清单走平台代理时由代理负责鉴权，这里不再带 Gitee 令牌
  if (!config.manifestUrl && config.token) headers.Authorization = `token ${config.token}`

  let response: Response
  try {
    response = await doFetch(target, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    const timedOut = error instanceof Error && /abort|timeout/i.test(error.message)
    emit(0, timedOut ? 'timeout' : 'network')
    return {
      ok: false,
      code: timedOut ? 'timeout' : 'network',
      message: timedOut ? '检查更新超时，请稍后再试' : '无法连接更新服务，请检查网络'
    }
  }

  if (!response.ok) {
    emit(response.status, `http_${response.status}`)
    const code = mapStatus(response.status)
    return { ok: false, code, message: errorText(code) }
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    emit(response.status, 'feed_invalid')
    return { ok: false, code: 'update_format_invalid', message: errorText('update_format_invalid') }
  }

  const parsed = config.manifestUrl ? normalizeManifest(body) : normalizeGiteeRelease(body)
  if (!parsed) {
    emit(response.status, 'feed_invalid')
    return { ok: false, code: 'update_format_invalid', message: errorText('update_format_invalid') }
  }

  // 静态清单里若还写着旧慢源地址，改到国内源同目录，避免 119MB 又绕回 47
  const release = config.manifestUrl ? alignManifestAssets(parsed, config.manifestUrl) : parsed

  emit(response.status, `ok:${release.version}`)
  return { ok: true, release }
}

/**
 * 挑当前平台可用的安装包。
 * 优先「平台 + 架构」都匹配的，其次只匹配平台；架构信息缺失时视为通用。
 *
 * ia32 单独一档：`x86` 是 32 位、`x86_64` 是 64 位，用同一个正则既会漏也会错，
 * 所以按架构给每个候选打标签再挑，而不是几条「包含 x64」的正则碰运气。
 */
export function pickAsset(
  assets: UpdateAsset[],
  platform: string,
  arch: string
): UpdateAsset | undefined {
  const wanted = assets.filter((asset) => asset.platform === platform || asset.platform === undefined)
  if (wanted.length === 0) return undefined

  /** 包名里的架构；认不出返回 'any'（单架构产物） */
  const archOf = (name: string): 'ia32' | 'x64' | 'arm64' | 'any' => {
    const lower = name.toLowerCase()
    if (/arm64|aarch64/.test(lower)) return 'arm64'
    if (/ia32|x86(?!_64)|i[3-6]86/.test(lower)) return 'ia32'
    if (/x64|x86[_-]64|amd64/.test(lower)) return 'x64'
    return 'any'
  }

  const host = arch === 'arm64' ? 'arm64' : arch === 'ia32' ? 'ia32' : 'x64'
  const exact = wanted.find((asset) => archOf(asset.name) === host)
  if (exact) return exact

  // Apple Silicon 能通过 Rosetta 跑 Intel 构建，所以 arm64 机器允许降级到 x64；
  // 反过来不行——Intel Mac 打不开 arm64 的包，装上就是坏的。
  if (host === 'arm64') {
    const rosetta = wanted.find((asset) => archOf(asset.name) === 'x64')
    if (rosetta) return rosetta
  }
  // 64 位 Windows 能跑 32 位包（WOW64）；32 位系统拿到 x64 包会直接起不来
  if (host === 'x64' && platform === 'win32') {
    const wow64 = wanted.find((asset) => archOf(asset.name) === 'ia32')
    if (wow64) return wow64
  }

  // 名字里完全没有架构信息：单架构产物，按平台唯一产物处理
  const archless = wanted.find((asset) => archOf(asset.name) === 'any')
  if (archless) return archless

  // 只剩「架构不匹配」的包时宁可返回 undefined（界面提示暂无可用更新），
  // 也不能靠 wanted[0] 蒙一个——那会让 Intel Mac 下到 arm64 的 dmg。
  return undefined
}
