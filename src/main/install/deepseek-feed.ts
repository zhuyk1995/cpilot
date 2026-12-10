/**
 * DeepSeek 桌面端的版本检查。
 *
 * 官方不公布版本号：`download.deepseek.com` 只有固定的 `dsh-latest-*` 路径
 * （`latest.yml` / `version.json` 之类全部 404），harness 页面也没有版本信息。
 *
 * 但安装包本身带着版本号：NSIS 打包的 exe 是标准 PE 文件，资源段里的
 * `VS_FIXEDFILEINFO` 就是 `ProductVersion`（实测 `0.2.2.0`）。而本机版本用的
 * `readDesktopVersion` 读的正是同一个字段（PowerShell 的 `VersionInfo.ProductVersion`），
 * 所以两边可以直接比较，不存在量纲不一致。
 *
 * 关键：**不下载整个包**。286MB 只为读 4 个数字不可接受，这里用 HTTP Range
 * 只取头部 2MB——PE 头、节表与 `.rsrc` 都在这个范围内（实测 `.rsrc` 位于 0x8800）。
 *
 * macOS 的 dmg 是压缩镜像（`zXZ` 开头），4KB 内读不到 Info.plist 里的版本号，
 * 读完整个 263MB 才能拿到——所以 mac 上不提示更新，界面照旧显示「下载安装」。
 */
import { isNewerVersion } from '../../shared/update.ts'
/** 第一段只取这么多：PE 头 + 节表足够定位资源段 */
const PE_HEADER_BYTES = 8 * 1024
/** 第二段从资源段起点往后取这么多：资源目录 + VS_VERSIONINFO 都在这里 */
const PE_RESOURCE_BYTES = 64 * 1024
const FETCH_TIMEOUT = 15_000

/** 与 claude-feed 同样的缓存策略：成功 6 小时，失败 10 分钟 */
const HIT_TTL = 6 * 60 * 60 * 1000
const MISS_TTL = 10 * 60 * 1000
/** 「检查更新」连点的下限 */
const FORCE_MIN_INTERVAL = 30_000

export interface DeepseekRelease {
  version: string
}

interface CacheSlot {
  at: number
  value: DeepseekRelease | undefined
}

const cache = new Map<string, CacheSlot>()

export function resetDeepseekFeedCache(): void {
  cache.clear()
}

let liveLookupEnabled = true
/** 单测里关掉网络 */
export function setDeepseekFeedEnabled(enabled: boolean): void {
  liveLookupEnabled = enabled
}

/** PE 布局：资源段文件起点 + 版本资源的文件偏移（后者可能因缓冲区不够而拿不到） */
export interface PeLayout {
  /** 资源段在文件里的起始偏移：调用方据此决定第二段要取到哪 */
  resourceSectionOffset: number
  /** 资源段在文件里的长度：版本资源一定落在这一段内 */
  resourceSectionSize: number
  /** VS_VERSIONINFO 的文件偏移；缓冲区没覆盖到时为 undefined */
  versionOffset?: number
}

/**
 * 解析 PE 头与资源目录。
 *
 * 固定窗口不可靠：实测 node.exe 的 `.rsrc` 在 2MB 之后，固定取 2MB 会读不到；
 * DeepSeek 安装包的资源段则在 34816。所以先用一小段拿到资源段起点，
 * 再按「从头到资源段之后」取一次前缀。
 *
 * 只看已读入的缓冲区，不做 IO。不是有效 PE 时返回 undefined。
 */
export function parsePeLayout(buffer: Buffer): PeLayout | undefined {
  if (buffer.length < 0x40) return undefined

  const peOffset = buffer.readUInt32LE(0x3c)
  if (peOffset + 24 > buffer.length) return undefined
  if (buffer.readUInt32LE(peOffset) !== 0x00004550) return undefined // 'PE\0\0'

  const numSections = buffer.readUInt16LE(peOffset + 6)
  const optionalSize = buffer.readUInt16LE(peOffset + 20)
  const optionalOffset = peOffset + 24
  if (optionalOffset + optionalSize > buffer.length) return undefined

  // PE32+ 的数据目录从 112 开始，PE32 从 96；资源目录是第 3 项（索引 2）
  const is64 = buffer.readUInt16LE(optionalOffset) === 0x20b
  const dataDirOffset = optionalOffset + (is64 ? 112 : 96)
  if (dataDirOffset + 20 > buffer.length) return undefined
  const resourceRva = buffer.readUInt32LE(dataDirOffset + 16)
  if (!resourceRva) return undefined

  const sectionTable = optionalOffset + optionalSize
  const sections: Array<{ va: number; vsize: number; raw: number; rsize: number }> = []
  for (let index = 0; index < numSections; index += 1) {
    const offset = sectionTable + index * 40
    if (offset + 40 > buffer.length) return undefined
    sections.push({
      va: buffer.readUInt32LE(offset + 12),
      vsize: buffer.readUInt32LE(offset + 8),
      raw: buffer.readUInt32LE(offset + 20),
      rsize: buffer.readUInt32LE(offset + 16)
    })
  }

  const rvaToOffset = (rva: number): number | undefined => {
    for (const section of sections) {
      const span = Math.max(section.vsize, section.rsize)
      if (rva >= section.va && rva < section.va + span) return section.raw + (rva - section.va)
    }
    return undefined
  }

  const resourceSectionOffset = rvaToOffset(resourceRva)
  if (resourceSectionOffset === undefined) return undefined
  const resourceSection = sections.find((section) => {
    const span = Math.max(section.vsize, section.rsize)
    return resourceRva >= section.va && resourceRva < section.va + span
  })
  const resourceSectionSize = resourceSection?.rsize ?? 0

  // 资源目录三层：TYPE → NAME → LANG，最后一级指向 IMAGE_RESOURCE_DATA_ENTRY
  const findVersionData = (dirOffset: number, level: number): number | undefined => {
    if (dirOffset + 16 > buffer.length) return undefined
    const named = buffer.readUInt16LE(dirOffset + 12)
    const ids = buffer.readUInt16LE(dirOffset + 14)
    for (let index = 0; index < named + ids; index += 1) {
      const entry = dirOffset + 16 + index * 8
      if (entry + 8 > buffer.length) return undefined
      const nameOrId = buffer.readUInt32LE(entry)
      const target = buffer.readUInt32LE(entry + 4)
      // 第一层只认 RT_VERSION(16)
      if (level === 0 && (nameOrId & 0x80000000 ? true : nameOrId !== 16)) continue

      if (target & 0x80000000) {
        const found = findVersionData(resourceSectionOffset + (target & 0x7fffffff), level + 1)
        if (found !== undefined) return found
      } else if (level === 2) {
        const dataEntry = resourceSectionOffset + target
        if (dataEntry + 16 > buffer.length) continue
        const dataOffset = rvaToOffset(buffer.readUInt32LE(dataEntry))
        if (dataOffset !== undefined) return dataOffset
      }
    }
    return undefined
  }

  return {
    resourceSectionOffset,
    resourceSectionSize,
    versionOffset: findVersionData(resourceSectionOffset, 0)
  }
}

/**
 * 从 PE 镜像里读出 `ProductVersion`（`VS_FIXEDFILEINFO.dwProductVersionMS/LS`）。
 *
 * 只看已读入的缓冲区，不做 IO：调用方决定读多少字节。
 * 任何结构对不上都返回 undefined——这不是解析器竞赛，读不到就不报更新。
 */
export function readPeProductVersion(buffer: Buffer): string | undefined {
  const versionDataOffset = parsePeLayout(buffer)?.versionOffset
  if (versionDataOffset === undefined) return undefined
  // VS_VERSIONINFO 里的 VS_FIXEDFILEINFO 以 0xFEEF04BD 开头
  const slice = buffer.subarray(
    versionDataOffset,
    Math.min(buffer.length, versionDataOffset + 8192)
  )
  const signatureAt = slice.indexOf(Buffer.from([0xbd, 0x04, 0xef, 0xfe]))
  if (signatureAt < 0) return undefined

  return formatPeProductVersion(
    slice.readUInt32LE(signatureAt + 8),
    slice.readUInt32LE(signatureAt + 12)
  )
}

/**
 * 把 `VS_FIXEDFILEINFO` 的两个版本 DWORD 拼成 Windows 显示的形式。
 *
 * Windows 至少给三段：node.exe 的固定信息是 24.14.1.0，PowerShell 读出来是
 * `24.14.1`；24.23.0.0 读出来是 `24.23.0`（CI 上就是这么炸的——裁到两段会得到
 * `24.23`，与本机版本号对不上）。所以只裁第四段，前三段永远保留。
 */
export function formatPeProductVersion(ms: number, ls: number): string {
  const parts = [ms >>> 16, ms & 0xffff, ls >>> 16, ls & 0xffff]
  while (parts.length > 3 && parts[parts.length - 1] === 0) parts.pop()
  return parts.join('.')
}

/**
 * 取一段字节。服务器不支持 Range（返回 200 而不是 206）时放弃：
 * 为了版本号下载 286MB 不可接受。
 */
async function fetchRange(
  url: string,
  start: number,
  end: number,
  fetchImpl: typeof fetch
): Promise<Buffer | undefined> {
  try {
    const response = await fetchImpl(url, {
      headers: { range: `bytes=${start}-${end}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT)
    })
    if (response.status !== 206) return undefined
    return Buffer.from(await response.arrayBuffer())
  } catch {
    return undefined
  }
}

/**
 * 两段式取版本：先 8KB 拿节表定位 `.rsrc`，再取「从头到资源段之后」的前缀。
 *
 * 一次固定窗口不可靠：`.rsrc` 的位置随打包工具而变（实测 node.exe 在 2MB 之后），
 * 固定取 2MB 会读不到。第二段必须仍然从 0 开始——解析器需要 PE 头与节表来
 * 把资源里的 RVA 换算成文件偏移，只给中间一段是没法解析的。
 */
async function fetchVersionBytes(url: string, fetchImpl: typeof fetch): Promise<string | undefined> {
  const header = await fetchRange(url, 0, PE_HEADER_BYTES - 1, fetchImpl)
  if (!header) return undefined

  // 头部就够时直接用（小安装包常见），省掉第二次请求
  const inline = readPeProductVersion(header)
  if (inline) return inline

  const layout = parsePeLayout(header)
  if (!layout) return undefined

  // 按节表里声明的资源段大小取，不猜固定窗口：实测这段 70KB，
  // 而版本资源落在段内 68KB 处，64KB 窗口会差一点
  const end = layout.resourceSectionOffset + Math.max(layout.resourceSectionSize, PE_RESOURCE_BYTES)
  const prefix = await fetchRange(url, 0, end - 1, fetchImpl)
  return prefix ? readPeProductVersion(prefix) : undefined
}

/**
 * 查 DeepSeek 桌面端最新版本。
 * `downloadUrl` 由调用方按当前平台从清单矩阵里解析（win32-x64 / darwin-*）。
 * macOS 直接返回 undefined：dmg 读不到版本号，不做假比较。
 */
export async function fetchLatestDeepseekVersion(
  env: { platform: string; arch: string },
  downloadUrl: string | undefined,
  fetchImpl: typeof fetch = fetch,
  force = false
): Promise<DeepseekRelease | undefined> {
  if (!liveLookupEnabled) return undefined
  if (env.platform !== 'win32') return undefined
  if (!downloadUrl) return undefined

  const key = `deepseek|${downloadUrl}`
  const hit = cache.get(key)
  if (hit) {
    const age = Date.now() - hit.at
    const fresh = force ? age < FORCE_MIN_INTERVAL : age < (hit.value ? HIT_TTL : MISS_TTL)
    if (fresh) return hit.value
  }

  const version = await fetchVersionBytes(downloadUrl, fetchImpl)
  const value = version ? { version } : undefined
  cache.set(key, { at: Date.now(), value })
  return value
}
/** 只在确实更新时返回 true */
export function isDeepseekUpdate(latest: string, installed: string): boolean {
  return isNewerVersion(latest, installed)
}
