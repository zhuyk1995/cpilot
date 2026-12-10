/**
 * Claude 桌面端 / Claude Code 的「最新版本」来源。
 *
 * 两者都**只查版本，不给直链**：
 *   - Claude 的安装包在 `downloads.claude.ai`，国内按地区封锁，界面保持「去官网安装」；
 *   - Claude Code 走 npm，更新方式是 `npm i -g @anthropic-ai/claude-code`，不该由 CPilot 代跑。
 *
 * Claude 的版本取自 Anthropic 自己提交到 winget-pkgs 的 MSIX 清单：里面同时有版本号、
 * 直链和 `PackageFamilyName`。族名必须与本机 `Get-AppxPackage` 报出来的一致——
 * 直装版（`Claude_pzs8sxrjxfjjc`，版本号 4.x/18.x 这种）与商店版
 * （`AnthropicPBC.Claude_fnn82j28hfe8t`，版本号 18.57950.2.0）是两条渠道，
 * 版本号体系不同，跨渠道比较只会给出假的「可更新」。
 *
 * 版本号从该目录的 commit Atom 源取（标题形如 `New version: Anthropic.Claude version 18.35363.2`），
 * 而不是 GitHub Contents API：API 匿名只有 60 次/小时，实测连打几十次就 403，
 * 而 `github.com` 的 Atom 与 `raw.githubusercontent.com` 不受这个限额约束。
 *
 * 两个源都做 6 小时缓存，失败缓存 10 分钟（探测会被窗口聚焦反复触发）。
 */
/** winget 仓库里 Claude 清单目录的提交源：每条标题都带版本号 */
const WINGET_CLAUDE_ATOM =
  'https://github.com/microsoft/winget-pkgs/commits/master/manifests/a/Anthropic/Claude.atom'

const WINGET_CLAUDE_MANIFEST = (version: string): string =>
  `https://raw.githubusercontent.com/microsoft/winget-pkgs/master/manifests/a/Anthropic/Claude/` +
  `${version}/Anthropic.Claude.installer.yaml`

const NPM_CLAUDE_CODE = 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest'

/** 成功结果缓存 6 小时（GitHub 匿名 API 只有 60 次/小时，探测会被窗口聚焦反复触发） */
const HIT_TTL = 6 * 60 * 60 * 1000
/**
 * 失败缓存 10 分钟：GitHub 匿名 API 只有 60 次/小时，命中失败时若只等 2 分钟就会
 * 反复重试把额度打空（实测连打几十次后返回 403）。10 分钟 → 每个源最多 6 次/小时。
 */
const MISS_TTL = 10 * 60 * 1000
/** 单次请求超时：GitHub 列表 + 清单要串行两跳，5s 会卡在边缘（实测 5.0s） */
const FETCH_TIMEOUT = 12_000
/** 「检查更新」连点的下限：同一源 30 秒内最多真查一次 */
const FORCE_MIN_INTERVAL = 30_000

export interface VersionFeed {
  version: string
  /** 版本所属的安装渠道族名（只有 Claude 桌面端有）；比对前必须与本机一致 */
  packageFamily?: string
}

/**
 * 版本源声明的渠道族名是否与本机一致。
 * 任一方读不到族名时按「一致」处理：不能因为读不到族名就永久关掉更新提示。
 */
export function matchesInstalledChannel(
  latestPackageFamily: string | undefined,
  installedFamily: string | undefined
): boolean {
  if (!latestPackageFamily || !installedFamily) return true
  return latestPackageFamily === installedFamily
}

interface CacheSlot {
  at: number
  value: VersionFeed | undefined
}

const cache = new Map<string, CacheSlot>()

export function resetVersionFeedCache(): void {
  cache.clear()
}

let liveLookupEnabled = true
/** 单测里关掉网络 */
export function setVersionFeedEnabled(enabled: boolean): void {
  liveLookupEnabled = enabled
}

/**
 * 读缓存。`force` 来自详情页「检查更新」按钮：用户主动点就该真的去查，
 * 但仍留 30 秒下限——连点几下不该把 GitHub 的 60 次/小时额度刷掉。
 */
function readCache(key: string, force = false): CacheSlot | undefined {
  const hit = cache.get(key)
  if (!hit) return undefined
  const age = Date.now() - hit.at
  if (force) return age < FORCE_MIN_INTERVAL ? hit : undefined
  const ttl = hit.value ? HIT_TTL : MISS_TTL
  return age < ttl ? hit : undefined
}

function writeCache(key: string, value: VersionFeed | undefined): void {
  cache.set(key, { at: Date.now(), value })
}

async function fetchText(url: string, fetchImpl: typeof fetch): Promise<string | undefined> {
  try {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT),
      headers: { accept: 'application/json' }
    })
    if (!response.ok) return undefined
    return await response.text()
  } catch {
    return undefined
  }
}

/** 版本号形如 18.35363.2 / 2.1.337；数值逐段比较，避免字典序把 18 排在 4 前面 */
function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * 从 commit Atom 源里挑出最新版本。
 * 条目标题形如 `New version: Anthropic.Claude version 18.35363.2 (#497428)`；
 * 提交可能一次带上多个版本号，全部收集后取最大（Atom 只给最近 20 条，够覆盖数月）。
 */
export function parseClaudeVersions(payload: unknown): string | undefined {
  if (typeof payload !== 'string') return undefined

  const versions: string[] = []
  // 三段与四段都要认：MSIX 的 PackageVersion 是四段，清单标题里偶尔也带第四段
  for (const match of payload.matchAll(/Anthropic\.Claude version (\d+(?:\.\d+)+)/g)) {
    versions.push(match[1])
  }
  if (versions.length === 0) return undefined

  versions.sort(compareVersions)
  return versions[versions.length - 1]
}

/** 从 installer.yaml 里读 `PackageFamilyName`（文件里可能有多条，取第一条即可） */
export function parsePackageFamily(manifest: unknown): string | undefined {
  if (typeof manifest !== 'string') return undefined
  return /^\s*PackageFamilyName:\s*(\S+)\s*$/m.exec(manifest)?.[1]
}

/**
 * 查 Claude 桌面端最新版本；读不到清单族名时返回 undefined（宁可漏报，不给跨渠道版本）。
 * `force` 由详情页「检查更新」传入，绕过 6 小时缓存（仍受 30 秒下限约束）。
 */
export async function fetchLatestClaudeVersion(
  fetchImpl: typeof fetch = fetch,
  force = false
): Promise<VersionFeed | undefined> {
  if (!liveLookupEnabled) return undefined

  const key = 'claude-desktop'
  const hit = readCache(key, force)
  if (hit) return hit.value

  const atom = await fetchText(WINGET_CLAUDE_ATOM, fetchImpl)
  const version = parseClaudeVersions(atom)
  const manifest = version ? await fetchText(WINGET_CLAUDE_MANIFEST(version), fetchImpl) : undefined
  const packageFamily = parsePackageFamily(manifest)

  const value = version && packageFamily ? { version, packageFamily } : undefined
  writeCache(key, value)
  return value
}

/** 查 Claude Code 最新版本（npm registry，无鉴权、无频控） */
export async function fetchLatestClaudeCodeVersion(
  fetchImpl: typeof fetch = fetch,
  force = false
): Promise<VersionFeed | undefined> {
  if (!liveLookupEnabled) return undefined

  const key = 'claude-code'
  const hit = readCache(key, force)
  if (hit) return hit.value

  const body = await fetchText(NPM_CLAUDE_CODE, fetchImpl)
  let version: string | undefined
  if (body) {
    try {
      const parsed = JSON.parse(body) as { version?: unknown }
      if (typeof parsed.version === 'string' && /^\d+\.\d+\.\d+/.test(parsed.version)) {
        version = parsed.version
      }
    } catch {
      version = undefined
    }
  }

  const value = version ? { version } : undefined
  writeCache(key, value)
  return value
}
