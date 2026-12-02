import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InstallerInfo, LocalTargetId } from '../../shared/local'
import { isOfficialDownloadUrl, TARGETS } from '../local/targets.ts'
import { fetchGithubAsset, fetchLatestGithubRelease } from './github-feed.ts'
import { fetchLatestLoopRelease } from './loop-feed.ts'
import {
  currentEnv,
  pickDownload,
  platformKey,
  platformLabel,
  type PlatformDownload,
  type TargetEnv
} from './platform.ts'

/**
 * 安装包清单：决定「有没有直链」「最新版本是多少」「当前平台该下哪个包」。
 *
 * 来源优先级：
 *   1. CPILOT_APPS_MANIFEST（URL 或本地路径）
 *   2. 安装目录里的 apps.json（extraResources 打到 resources/ 下）
 *   3. 开发目录 build/apps.json
 *   4. 代码内置兜底（只有官方页面信息，没有直链与版本）
 *
 * 平台：同一个应用在不同系统上是不同格式的包（Windows exe / macOS dmg）。
 * 清单用 `downloads` 矩阵表达，`loadInstallers(force, env)` 按当前平台解析出
 * 对外的 `downloadUrl`。矩阵里没有当前平台时，条目会带上
 * `unsupportedPlatform: true`，界面据此显示「暂无本平台安装包」——
 * 而不是退回去下另一个系统的包（那会导致下载 100MB 后打不开）。
 *
 * 这个模块刻意不依赖 electron，方便在纯 Node 下做单测与探测。
 */
export interface InstallerEntry {
  targetId: LocalTargetId
  pageUrl: string
  /** 已按当前平台解析好的直链；跨平台不可用或没有直链时为空 */
  downloadUrl?: string
  sha256?: string
  sizeHint?: string
  /** 清单声明的最新版本：用于「可更新」提示，不填则不做版本比较 */
  latestVersion?: string
  /** 更新说明，展示在提示条里 */
  notes?: string
  /** 安装器静默参数；为空表示按安装器默认交互走 */
  silentArgs?: string[]
  /** 平台矩阵（原始数据）：key 形如 `darwin-arm64` */
  downloads?: Record<string, PlatformDownload>
  /** 清单里明确没有当前平台的包（与「没有直链」不同） */
  unsupportedPlatform?: boolean
  availablePlatforms?: string[]
}

interface InstallerManifest {
  version: 1
  apps: InstallerEntry[]
}

/** 每个目标都要有内置条目，保证「检查更新/安装」链路完整 */
function defaultEntries(): InstallerEntry[] {
  return TARGETS.map((target) => ({
    targetId: target.id,
    pageUrl: target.downloadPageUrl ?? 'https://claude.ai/download',
    latestVersion: undefined
  }))
}

/**
 * 外部清单合并：DeepSeek 只接受官方直链，其他字段照常覆盖。
 * 外部清单若给了平铺的 downloadUrl（运维换包的老写法），就丢掉矩阵，
 * 让这条平铺直链生效——但仍然要过一遍平台校验，Linux/mac 上不会误用 Windows 包。
 */
function mergeEntry(base: InstallerEntry, override: InstallerEntry): InstallerEntry {
  const merged = { ...base, ...override }
  if (override.downloadUrl && !override.downloads) delete merged.downloads

  if (merged.targetId === 'deepseek' && merged.downloadUrl && !isOfficialDownloadUrl(merged.downloadUrl)) {
    delete merged.downloadUrl
    delete merged.sha256
  }
  return merged
}

/**
 * 把矩阵按当前平台解析成平铺字段。
 * 结果里保留 downloads，方便别的调用方换环境再解析一次。
 */
function resolveEntry(entry: InstallerEntry, env: TargetEnv): InstallerEntry {
  const resolution = pickDownload(entry, env)

  if (resolution.status === 'ok') {
    return {
      ...entry,
      downloadUrl: resolution.download.url,
      sha256: resolution.download.sha256 ?? entry.sha256,
      sizeHint: resolution.download.sizeHint ?? entry.sizeHint,
      unsupportedPlatform: false,
      availablePlatforms: undefined
    }
  }

  if (resolution.status === 'unsupported-platform') {
    return {
      ...entry,
      downloadUrl: undefined,
      sha256: undefined,
      unsupportedPlatform: true,
      availablePlatforms: resolution.available
    }
  }

  return { ...entry, unsupportedPlatform: false, availablePlatforms: undefined }
}

export function manifestCandidates(): string[] {
  const list: string[] = []
  if (process.env['CPILOT_APPS_MANIFEST']) list.push(process.env['CPILOT_APPS_MANIFEST'])
  if (process.resourcesPath) list.push(join(process.resourcesPath, 'apps.json'))
  list.push(join(process.env['CPILOT_APP_PATH'] ?? process.cwd(), 'build', 'apps.json'))
  return list
}

async function fetchManifest(source: string): Promise<InstallerManifest | undefined> {
  try {
    if (/^https?:\/\//.test(source)) {
      const response = await fetch(source, { signal: AbortSignal.timeout(6000) })
      if (!response.ok) return undefined
      return (await response.json()) as InstallerManifest
    }

    if (!existsSync(source)) return undefined
    return JSON.parse(await readFile(source, 'utf8')) as InstallerManifest
  } catch {
    return undefined
  }
}

/** 缓存按平台分开：单测里会分别用 darwin / win32 跑同一份清单 */
const cached = new Map<string, { at: number; entries: InstallerEntry[] }>()

export function resetInstallerCache(): void {
  cached.clear()
}

export async function loadInstallers(
  force = false,
  env: TargetEnv = currentEnv()
): Promise<InstallerEntry[]> {
  const key = platformKey(env)
  const hit = cached.get(key)
  if (!force && hit && Date.now() - hit.at < 30_000) return hit.entries

  const defaults = defaultEntries()
  let entries: InstallerEntry[] | undefined

  for (const source of manifestCandidates()) {
    const manifest = await fetchManifest(source)
    if (!manifest?.apps?.length) continue

    // 只按 defaults 合并：外部清单里凭空多出来的目标不会被采纳
    const merged = defaults.map((entry) => {
      const override = manifest.apps.find((item) => item.targetId === entry.targetId)
      return override ? mergeEntry(entry, override) : entry
    })
    entries = await applyLiveReleases(merged, env)
    break
  }

  const resolved = (entries ?? (await applyLiveReleases(defaults, env))).map((entry) =>
    resolveEntry(entry, env)
  )
  cached.set(key, { at: Date.now(), entries: resolved })
  return resolved
}

async function applyLiveReleases(entries: InstallerEntry[], env: TargetEnv): Promise<InstallerEntry[]> {
  const looped = await applyLoopLiveRelease(entries, env)
  return applyAigcLiveRelease(looped, env)
}

/**
 * 在条目上写入「当前平台这一格」的新下载项。
 * 版本没变就沿用清单里已核对过的 sha256；版本变了摘要也跟着变，必须丢弃旧摘要。
 */
function withLiveDownload(
  entry: InstallerEntry,
  env: TargetEnv,
  release: { version: string; downloadUrl: string; sizeHint?: string },
  fallbackNote: string
): InstallerEntry {
  const key = platformKey(env)
  const sameVersion = release.version === entry.latestVersion
  const known = entry.downloads?.[key]

  return {
    ...entry,
    latestVersion: release.version,
    downloads: {
      ...entry.downloads,
      [key]: {
        url: release.downloadUrl,
        sha256: sameVersion ? known?.sha256 : undefined,
        sizeHint: release.sizeHint ?? known?.sizeHint
      }
    },
    // 平铺字段同步一份，供不经过 resolveEntry 的老路径使用
    downloadUrl: release.downloadUrl,
    sha256: sameVersion ? known?.sha256 : undefined,
    notes: sameVersion ? entry.notes : fallbackNote
  }
}

/**
 * Loop 的分发目录没有 latest.json：用目录列表里的文件名覆盖清单里的版本与直链。
 * 当前平台没有包时（例如现在只有 Windows 包）feed 返回 undefined，
 * 这里什么都不改 —— 清单里 darwin 那一格本来就是空的，界面会显示「暂无 macOS 安装包」。
 */
async function applyLoopLiveRelease(
  entries: InstallerEntry[],
  env: TargetEnv
): Promise<InstallerEntry[]> {
  if (!entries.some((entry) => entry.targetId === 'loop')) return entries

  const release = await fetchLatestLoopRelease(env)
  if (!release) return entries

  return entries.map((entry) =>
    entry.targetId === 'loop'
      ? withLiveDownload(entry, env, release, '安装包来自平台分发目录，新版本暂按文件大小校验')
      : entry
  )
}

/** AIGC Studio：GitHub Releases，按平台取对应资产（macOS 为 dmg） */
async function applyAigcLiveRelease(
  entries: InstallerEntry[],
  env: TargetEnv
): Promise<InstallerEntry[]> {
  if (!entries.some((entry) => entry.targetId === 'aigc-studio')) return entries

  const release = await fetchGithubAsset('lei-q', 'callfans-aigc-studio', env)
  if (!release) return entries

  return entries.map((entry) =>
    entry.targetId === 'aigc-studio'
      ? withLiveDownload(entry, env, release, '安装包来自 GitHub Releases，新版本暂按文件大小校验')
      : entry
  )
}

export async function installerInfo(
  targetId: LocalTargetId,
  force = false,
  env: TargetEnv = currentEnv()
): Promise<InstallerInfo | undefined> {
  const entries = await loadInstallers(force, env)
  const entry = entries.find((item) => item.targetId === targetId)
  if (!entry) return undefined

  const available = entry.availablePlatforms?.map((key) => platformLabel(key))
  return {
    targetId,
    hasDirectDownload: Boolean(entry.downloadUrl),
    unsupportedPlatform: entry.unsupportedPlatform,
    platformNote: entry.unsupportedPlatform
      ? available?.length
        ? `当前系统暂时没有对应的安装包（现有：${[...new Set(available)].join(' / ')}）`
        : '当前系统暂时没有对应的安装包'
      : undefined,
    pageUrl: entry.pageUrl,
    downloadUrl: entry.downloadUrl,
    sizeHint: entry.sizeHint,
    latestVersion: entry.latestVersion,
    notes: entry.notes
  }
}

/** 保留给需要指定资产正则的调用方（例如只认某一个渠道的包） */
export { fetchLatestGithubRelease }
