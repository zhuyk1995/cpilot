import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InstallerInfo, LocalTargetId } from '../../shared/local'
import { isOfficialDownloadUrl, TARGETS } from '../local/targets.ts'
import { fetchLatestGithubRelease } from './github-feed.ts'
import { fetchLatestLoopRelease } from './loop-feed.ts'

/**
 * 安装包清单：决定「有没有直链」「最新版本是多少」。
 *
 * 来源优先级：
 *   1. CPILOT_APPS_MANIFEST（URL 或本地路径）
 *   2. 安装目录里的 apps.json（extraResources 打到 resources/ 下）
 *   3. 开发目录 build/apps.json
 *   4. 代码内置兜底（只有官方页面信息，没有直链与版本）
 *
 * DeepSeek 是本机桌面应用，同样进清单；但它的下载直链只认官方渠道
 * （deepseek.com / github.com/deepseek-ai），第三方打包站与网盘镜像一律丢弃，
 * 从源头杜绝「中间下载器」。没有直链时 UI 显示「安装包准备中」，
 * 不会把用户引导到任何外部下载页。
 * 这个模块刻意不依赖 electron，方便在纯 Node 下做单测与探测。
 */
export interface InstallerEntry {
  targetId: LocalTargetId
  pageUrl: string
  downloadUrl?: string
  sha256?: string
  sizeHint?: string
  /** 清单声明的最新版本：用于「可更新」提示，不填则不做版本比较 */
  latestVersion?: string
  /** 更新说明，展示在提示条里 */
  notes?: string
  /** 安装器静默参数；为空表示按安装器默认交互走 */
  silentArgs?: string[]
}

interface InstallerManifest {
  version: 1
  apps: InstallerEntry[]
}

/** 五个目标都要有内置条目，保证「检查更新/安装」链路完整 */
function defaultEntries(): InstallerEntry[] {
  return TARGETS.map((target) => ({
    targetId: target.id,
    pageUrl: target.downloadPageUrl ?? 'https://claude.ai/download',
    latestVersion: undefined
  }))
}

/** 外部清单合并：DeepSeek 只接受官方直链，其他字段照常覆盖 */
function mergeEntry(base: InstallerEntry, override: InstallerEntry): InstallerEntry {
  const merged = { ...base, ...override }
  if (merged.targetId === 'deepseek' && merged.downloadUrl && !isOfficialDownloadUrl(merged.downloadUrl)) {
    delete merged.downloadUrl
    delete merged.sha256
  }
  return merged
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

let cached: { at: number; entries: InstallerEntry[] } | undefined

export function resetInstallerCache(): void {
  cached = undefined
}

export async function loadInstallers(force = false): Promise<InstallerEntry[]> {
  if (!force && cached && Date.now() - cached.at < 30_000) return cached.entries

  const defaults = defaultEntries()
  for (const source of manifestCandidates()) {
    const manifest = await fetchManifest(source)
    if (!manifest?.apps?.length) continue

    // 只按 defaults 合并：外部清单里凭空多出来的目标不会被采纳
    const merged = defaults.map((entry) => {
      const override = manifest.apps.find((item) => item.targetId === entry.targetId)
      return override ? mergeEntry(entry, override) : entry
    })
    const entries = await applyLoopLiveRelease(merged)
    cached = { at: Date.now(), entries }
    return entries
  }

  const looped = await applyLoopLiveRelease(defaults)
  const entries = await applyAigcLiveRelease(looped)
  cached = { at: Date.now(), entries }
  return entries
}

/**
 * Loop 的分发目录没有 latest.json：用目录列表里的文件名覆盖清单里的版本与直链。
 * 失败时保留 build/apps.json 的写死值，保证离线也能安装已知版本。
 */
async function applyLoopLiveRelease(entries: InstallerEntry[]): Promise<InstallerEntry[]> {
  const loop = entries.find((item) => item.targetId === 'loop')
  if (!loop) return entries

  const release = await fetchLatestLoopRelease()
  if (!release) return entries

  // 版本没变就沿用清单里已核对过的 sha256；版本变了摘要也跟着变，必须丢弃旧摘要
  return entries.map((entry) => {
    if (entry.targetId !== 'loop') return entry
    if (release.version === entry.latestVersion && entry.sha256) {
      return { ...entry, downloadUrl: release.downloadUrl }
    }
    return {
      ...entry,
      latestVersion: release.version,
      downloadUrl: release.downloadUrl,
      sha256: undefined,
      notes: '安装包来自平台分发目录，新版本暂按文件大小校验'
    }
  })
}

/** AIGC Studio：GitHub Releases 的 Windows 安装包直链与版本 */
const AIGC_ASSET = /^AIGC-Studio-\d+\.\d+\.\d+-win-x64\.exe$/i

async function applyAigcLiveRelease(entries: InstallerEntry[]): Promise<InstallerEntry[]> {
  if (!entries.some((entry) => entry.targetId === 'aigc-studio')) return entries

  const release = await fetchLatestGithubRelease(
    'lei-q',
    'callfans-aigc-studio',
    AIGC_ASSET
  )
  if (!release) return entries

  return entries.map((entry) => {
    if (entry.targetId !== 'aigc-studio') return entry
    // 版本没变说明 sha256 仍然对应这个安装包；版本变了就丢弃旧摘要，
    // 改用安装器里的文件大小校验，绝不用旧哈希去校验新文件。
    if (release.version === entry.latestVersion && entry.sha256) {
      return { ...entry, downloadUrl: release.downloadUrl }
    }
    return {
      ...entry,
      latestVersion: release.version,
      downloadUrl: release.downloadUrl,
      sha256: undefined,
      notes: '安装包来自 GitHub Releases，新版本暂按文件大小校验'
    }
  })
}

export async function installerInfo(
  targetId: LocalTargetId,
  force = false
): Promise<InstallerInfo | undefined> {
  const entries = await loadInstallers(force)
  const entry = entries.find((item) => item.targetId === targetId)
  if (!entry) return undefined

  return {
    targetId,
    hasDirectDownload: Boolean(entry.downloadUrl),
    pageUrl: entry.pageUrl,
    downloadUrl: entry.downloadUrl,
    sizeHint: entry.sizeHint,
    latestVersion: entry.latestVersion,
    notes: entry.notes
  }
}
