/**
 * 应用图标的真实来源：从本机已安装的应用里取官方图标。
 *
 * 为什么不用内置素材：
 *   1. 第三方品牌 logo 打包进安装包属于再分发，没必要；
 *   2. 本机就有一份最准确的——用户桌面上看到的那个。
 *
 * Windows 的 MSIX/AppX 包会把图标放在 `Assets/` 下，命名规则是
 *   Square310x310Logo.scale-400.png   ← 最大，带底板的完整图标
 *   Square150x150Logo.png
 *   Square44x44Logo.targetsize-256_altform-unplated.png      ← 单色，深色背景用
 *   Square44x44Logo.targetsize-256_altform-lightunplated.png ← 单色，浅色背景用
 * 实测命名和直觉相反：`lightunplated` 才是黑色（配浅色背景）。
 *
 * 两类图标要分开处理：
 *   - `plated`（四角不透明，如 Claude 的橙色圆角块）：直接显示，不套容器；
 *   - 单色线条（如 ChatGPT）：界面用 CSS 按主题反色，不额外加底色。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppIcon } from '../../shared/local'
import { opaqueRatio } from './png-alpha.ts'

/** 128px 足够 44px 的 2x 显示 */
export type AppIconInfo = AppIcon

/**
 * 方形候选，尺寸从大到小。
 *
 * 实测命名和行为并不对应直觉：
 *   - Claude 的 `Square310x310Logo.scale-400.png`（1240px）只是**透明前景**（星芒），
 *     真正带橙色底板的完整图标在 `Square44x44Logo.targetsize-256.png`；
 *   - ChatGPT 干脆没有带底板的方形图，全是单色线条。
 * 所以不认文件名含义，逐个量「不透明像素占比」，> 80% 才算自带底板。
 */
const PLATED_CANDIDATES = [
  'Square44x44Logo.targetsize-256.png',
  'Square44x44Logo.scale-400.png',
  'Square44x44Logo.scale-200.png',
  'Square44x44Logo.scale-150.png',
  'Square44x44Logo.scale-125.png',
  'Square44x44Logo.png',
  'Square150x150Logo.scale-200.png',
  'Square150x150Logo.png',
  'Square310x310Logo.scale-400.png',
  'Square310x310Logo.scale-200.png',
  'Square310x310Logo.png'
]

/** 都不带底板时，退到单色版；优先浅色背景用的那一张（实测是黑色，靠 dark:invert 适配深色） */
const MONO_CANDIDATES = [
  'Square44x44Logo.targetsize-256_altform-lightunplated.png',
  'Square44x44Logo.targetsize-256_altform-unplated.png',
  'Square44x44Logo.targetsize-96_altform-lightunplated.png',
  'Square44x44Logo.targetsize-96_altform-unplated.png'
]

const CACHE = new Map<string, AppIconInfo | null>()

/**
 * 读图并判断是否自带底板：用「不透明像素占比」而不是「四角」。
 *
 * 圆角图标（Claude 的橙色块）四角天然透明，按四角判断会误判成单色线条；
 * 实测带底板的图占比都在 93% 以上，单色线条在 30% 左右，80% 做分界很稳。
 *
 * 原文件直接转 data URL，不在这里缩放：图标本身最大 256px，浏览器缩放质量更好，
 * 也省掉一次图像解码（主进程不用依赖 Electron 的 nativeImage，这条逻辑因此可测）。
 */
function inspect(path: string): AppIconInfo | undefined {
  try {
    const buffer = readFileSync(path)
    const ratio = opaqueRatio(buffer)
    if (ratio === undefined) return undefined
    return { url: `data:image/png;base64,${buffer.toString('base64')}`, plated: ratio > 0.8 }
  } catch {
    return undefined
  }
}

/** 在 Assets/assets 目录里按候选顺序挑第一张可用的 */
function pickFromDir(dir: string, names: string[]): string | undefined {
  for (const name of names) {
    const file = join(dir, name)
    if (existsSync(file)) return file
  }
  return undefined
}

/**
 * 取某个应用的官方图标。
 * 目前覆盖 MSIX/AppX（Claude、ChatGPT）；其余来源返回 undefined，由界面回退到内置图形。
 */
export function readAppIcon(input: {
  id: string
  installSource?: string
  binaryPath?: string
}): AppIconInfo | undefined {
  const cacheKey = `${input.id}|${input.installSource ?? ''}|${input.binaryPath ?? ''}`
  if (CACHE.has(cacheKey)) return CACHE.get(cacheKey) ?? undefined

  let result: AppIconInfo | undefined

  if (input.installSource === 'appx' && input.binaryPath) {
    const dirs = ['Assets', 'assets']
      .map((name) => join(input.binaryPath as string, name))
      .filter((dir) => existsSync(dir))

    for (const dir of dirs) {
      // 先找带底板的完整图标
      for (const name of PLATED_CANDIDATES) {
        const file = join(dir, name)
        if (!existsSync(file)) continue
        const found = inspect(file)
        if (found?.plated) {
          result = found
          break
        }
      }
      if (result) break
    }

    // 全是单色线条时，取最大的一张做单色图标
    if (!result) {
      for (const dir of dirs) {
        const file = pickFromDir(dir, MONO_CANDIDATES)
        const found = file ? inspect(file) : undefined
        if (found) {
          result = { ...found, plated: false }
          break
        }
      }
    }
  }

  CACHE.set(cacheKey, result ?? null)
  return result
}

/** 清掉缓存（应用升级后路径不变但图标可能换） */
export function resetAppIconCache(): void {
  CACHE.clear()
}

/** 诊断用：列出包内实际存在的图标文件名 */
export function listPackageIcons(binaryPath: string): string[] {
  const dir = ['Assets', 'assets'].map((name) => join(binaryPath, name)).find((d) => existsSync(d))
  if (!dir) return []
  try {
    return readdirSync(dir).filter((name) => /\.png$/i.test(name))
  } catch {
    return []
  }
}
