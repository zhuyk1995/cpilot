/**
 * 平台决策层：把「当前是什么系统、该下哪个包、该用哪种安装器」
 * 从各处散落的 `process.platform === 'win32'` 收敛到这里。
 *
 * 为什么单独一个模块：本机只有 Windows，macOS 分支没法真机跑。
 * 这里的函数全部接受 env 参数（默认取当前环境），单测里注入
 * `{ platform: 'darwin', arch: 'arm64' }` 就能在 Windows 上把 mac 分支走一遍。
 *
 * 最重要的一条：**绝不能在 macOS 上下 Windows 安装包**。
 * 所以只要清单给了平台矩阵，就只认矩阵里这个平台的项；矩阵里没有就返回
 * 「该平台不支持」，不会退回去用那条写死的 win-x64 直链。
 */

export type AppPlatform = 'win32' | 'darwin' | 'linux'
export type AppArch = 'x64' | 'arm64' | 'ia32'

export interface TargetEnv {
  platform: AppPlatform
  arch: AppArch
}

/** 安装包的落盘形态，决定用哪种方式执行 */
export type InstallerKind = 'msix' | 'exe' | 'dmg' | 'pkg' | 'zip' | 'appimage' | 'deb' | 'unknown'

/** 某个平台可用的下载项 */
export interface PlatformDownload {
  url: string
  sha256?: string
  sizeHint?: string
}

/** 下载项解析结果：区分「有包」「这个平台没有」「压根没有直链」三种情况 */
export type DownloadResolution =
  | { status: 'ok'; download: PlatformDownload }
  | { status: 'unsupported-platform'; available: string[] }
  | { status: 'none' }

/** 清单里可能带平台矩阵的条目（结构与 InstallerEntry 兼容，避免循环依赖） */
export interface PlatformAwareEntry {
  downloadUrl?: string
  sha256?: string
  sizeHint?: string
  /** 平台矩阵：key 形如 `darwin-arm64` / `win32-x64` */
  downloads?: Record<string, PlatformDownload>
}

const PLATFORMS: AppPlatform[] = ['win32', 'darwin', 'linux']

/**
 * 当前进程所在平台与架构；未知平台按 linux 处理（不冒充 Windows）。
 *
 * ia32 必须认出来：Windows 32 位包（`CPilot-Setup-<版本>-ia32.exe`）装在 32 位系统上时
 * `process.arch` 是 `ia32`，以前一律当成 x64，结果会去下 x64 的安装包 —— 装了也跑不起来。
 */
export function currentEnv(): TargetEnv {
  const platform: AppPlatform = PLATFORMS.includes(process.platform as AppPlatform)
    ? (process.platform as AppPlatform)
    : 'linux'
  const arch: AppArch =
    process.arch === 'arm64' ? 'arm64' : process.arch === 'ia32' ? 'ia32' : 'x64'
  return { platform, arch }
}

export const platformKey = (env: TargetEnv): string => `${env.platform}-${env.arch}`

export function installerKind(fileName: string): InstallerKind {
  const name = fileName.toLowerCase()
  if (/\.(msix|appx|msixbundle|appxbundle)$/.test(name)) return 'msix'
  if (/\.exe$/.test(name)) return 'exe'
  if (/\.dmg$/.test(name)) return 'dmg'
  if (/\.pkg$/.test(name)) return 'pkg'
  if (/\.zip$/.test(name)) return 'zip'
  if (/\.appimage$/.test(name)) return 'appimage'
  if (/\.deb$/.test(name)) return 'deb'
  return 'unknown'
}

/**
 * 从文件名判断这是哪个平台的包。
 *
 * 判据是文件名里的平台标记，而不是扩展名——因为 mac 的 `.zip` 和
 * Windows 的 `.zip` 长得一样，只靠扩展名会误判。扩展名只做兜底。
 */
export function assetPlatform(fileName: string): AppPlatform | 'any' {
  const name = fileName.toLowerCase()

  // 明确的 mac 标记优先：dmg/pkg 只有 mac 会用
  if (/\.(dmg|pkg)$/.test(name)) return 'darwin'
  if (/(?:^|[-_.])mac(?:os)?(?:[-_.]|$)/.test(name)) return 'darwin'
  if (/darwin|universal\.(?:dmg|zip|pkg)$/.test(name)) return 'darwin'
  if (/\.(appimage|deb)$/.test(name)) return 'linux'

  // Windows：文件名里带 windows / win-x64 / win_arm64 / win32，或者就是 exe/msi
  if (/windows|win(?:32|64)?[-_.](?:x64|arm64|ia32)/.test(name)) return 'win32'
  if (/\.(exe|msi)$/.test(name)) return 'win32'

  return 'any'
}

/** 架构标记；认不出就当通用包 */
export function assetArch(fileName: string): AppArch | 'any' {
  const name = fileName.toLowerCase()
  if (/arm64|aarch64/.test(name)) return 'arm64'
  // ia32 要先于 x64 判断：`x86` 与 `x86_64` 只差一个下划线，顺序错了 32 位包会被当成 64 位
  if (/ia32|x86(?!_64)|i[3-6]86/.test(name)) return 'ia32'
  if (/x64|amd64|x86[_-]64/.test(name)) return 'x64'
  // Tauri 的 mac 产物常用 aarch64/x86_64，已在上面覆盖；universal 视为通用
  return 'any'
}

/**
 * 架构是否可用。
 *
 * Apple Silicon 能通过 Rosetta 跑 x64 包，所以 arm64 机器接受 arm64 与 x64；
 * Intel 机器不能跑 arm64 包，所以 x64 机器只接受 x64。方向不能反。
 * 32 位 Windows 只能跑 ia32 包：x64 的 exe 在 32 位系统上根本起不来。
 */
export function archAcceptable(asset: AppArch | 'any', host: AppArch): boolean {
  if (asset === 'any' || asset === host) return true
  if (host === 'arm64') return asset === 'x64'
  // 64 位 Windows 能跑 32 位包（WOW64），反向不行
  if (host === 'x64') return asset === 'ia32'
  return false
}

/** 这个文件名是否是当前平台能用的安装包 */
export function assetMatches(fileName: string, env: TargetEnv): boolean {
  const platform = assetPlatform(fileName)
  if (platform !== 'any' && platform !== env.platform) return false
  return archAcceptable(assetArch(fileName), env.arch)
}

/** 同一平台多个格式时的偏好：dmg 双击即挂载最直观，pkg 次之，zip 要手动解压 */
export function formatPriority(fileName: string): number {
  switch (installerKind(fileName)) {
    case 'dmg':
      return 0
    case 'pkg':
      return 1
    case 'msix':
      return 0
    case 'exe':
      return 1
    case 'zip':
      return 3
    default:
      return 4
  }
}

/** URL 里的文件名；解析失败返回空串 */
export function fileNameOf(url: string): string {
  try {
    const name = new URL(url).pathname.split('/').pop() ?? ''
    return decodeURIComponent(name)
  } catch {
    return ''
  }
}

/**
 * 解析该条目在当前平台可用的下载项。
 *
 * 顺序很重要：
 * 1. 有 `downloads` 矩阵 → 只认矩阵。矩阵里没有这个平台就明确说「不支持」，
 *    **不回落** `downloadUrl`（那条通常是 Windows 直链，回落就是下错包）；
 * 2. 没有矩阵 → 看平铺的 `downloadUrl`，但必须文件名平台匹配才用，
 *    否则同样视为「不支持」，而不是硬着头皮下载。
 */
export function pickDownload(entry: PlatformAwareEntry, env: TargetEnv): DownloadResolution {
  const matrix = entry.downloads
  if (matrix && Object.keys(matrix).length > 0) {
    const exact = matrix[platformKey(env)]
    if (exact) return { status: 'ok', download: exact }

    // Apple Silicon 可以跑 Intel 包：matrix 里只有 darwin-x64 时允许降级
    if (env.platform === 'darwin' && env.arch === 'arm64') {
      const rosetta = matrix['darwin-x64']
      if (rosetta) return { status: 'ok', download: rosetta }
    }

    return { status: 'unsupported-platform', available: Object.keys(matrix).sort() }
  }

  if (!entry.downloadUrl) return { status: 'none' }

  const fileName = fileNameOf(entry.downloadUrl)
  if (fileName && !assetMatches(fileName, env)) {
    return { status: 'unsupported-platform', available: [assetPlatform(fileName)].filter((p) => p !== 'any') }
  }

  return {
    status: 'ok',
    download: { url: entry.downloadUrl, sha256: entry.sha256, sizeHint: entry.sizeHint }
  }
}

/** 从一组候选文件名里挑当前平台最合适的一个（feed 用） */
export function pickBestAsset(fileNames: string[], env: TargetEnv): string | undefined {
  return fileNames
    .filter((name) => assetMatches(name, env))
    .sort((a, b) => {
      const byFormat = formatPriority(a) - formatPriority(b)
      if (byFormat !== 0) return byFormat
      // 架构精确匹配优先于 Rosetta 降级
      const exact = (n: string): number => (assetArch(n) === env.arch ? 0 : 1)
      return exact(a) - exact(b)
    })[0]
}

/** 平台的中文名，用于界面提示；传 'darwin-arm64' 这类 key 也能认 */
export function platformLabel(platform: string): string {
  if (platform.startsWith('darwin')) return 'macOS'
  if (platform.startsWith('win32')) return 'Windows'
  return 'Linux'
}
