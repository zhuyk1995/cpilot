/**
 * 应用品牌图标：概览卡片、侧边栏、详情页、更新弹窗共用同一套，避免同一个应用长两种样子。
 *
 * 有官方矢量标记的（Claude / ChatGPT / Claude Code / DeepSeek）取 brand-paths.ts 里的路径，
 * 底色取品牌主色；其余三个没有公开的矢量标记，直接用应用自带的位图图标。
 */
import type { ReactNode } from 'react'
import type { AppIcon } from '@shared/local'
import type { AppId } from '../../types'
import { BRAND_PATHS } from './brand-paths'
import loopBrand from '../../assets/brand/loop.png'
import aigcStudioBrand from '../../assets/brand/aigc-studio.png'
import callfansLiteBrand from '../../assets/brand/callfans-lite.png'

/** 底板：圆角方块，比圆角矩形更接近系统应用图标的观感 */
function Tile({ size, bg, children }: { size: number; bg: string; children: ReactNode }) {
  return (
    <span
      className="grid shrink-0 place-items-center overflow-hidden rounded-[24%]"
      style={{ width: size, height: size, background: bg }}
    >
      {children}
    </span>
  )
}

/** 官方标记：单色，默认缩放到方块的 56%；个别标记在 24 网格里留白多，单独放大 */
function Mark({
  path,
  size,
  color = '#fff',
  ratio = 0.56
}: {
  path: string
  size: number
  color?: string
  ratio?: number
}) {
  const edge = Math.round(size * ratio)
  return (
    <svg width={edge} height={edge} viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <path d={path} />
    </svg>
  )
}

function ClaudeGlyph({ size }: { size: number }) {
  return (
    <Tile size={size} bg="#D97757">
      <Mark path={BRAND_PATHS.claude} size={size} />
    </Tile>
  )
}

function ChatGptGlyph({ size }: { size: number }) {
  return (
    <Tile size={size} bg="#17140F">
      <Mark path={BRAND_PATHS.chatgpt} size={size} />
    </Tile>
  )
}

function ClaudeCodeGlyph({ size }: { size: number }) {
  return (
    <Tile size={size} bg="#2B2A28">
      {/* Claude Code 的标记在 24 网格里上下留白较多，放大到 0.7 才和其它图标同一视觉重量 */}
      <Mark path={BRAND_PATHS.claudeCode} size={size} ratio={0.7} />
    </Tile>
  )
}

function DeepSeekGlyph({ size }: { size: number }) {
  return (
    <Tile size={size} bg="#5786FE">
      <Mark path={BRAND_PATHS.deepseek} size={size} />
    </Tile>
  )
}

/**
 * 自带底板的完整图标：直接铺满方块。
 * 圆角已经烘进位图（见 scripts/build-brand-assets.mjs），这里不再叠 rounded，
 * 否则两层圆角半径不一致时边缘会露出一圈底色。
 */
function PlatedGlyph({ src, size }: { src: string; size: number }) {
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="plated-brand-icon shrink-0 object-contain select-none"
    />
  )
}

/** Loop：自带黑色圆角底板 */
function LoopGlyph({ size }: { size: number }) {
  return <PlatedGlyph src={loopBrand} size={size} />
}

/** AIGC Studio：自带紫色圆角底板 */
function AigcStudioGlyph({ size }: { size: number }) {
  return <PlatedGlyph src={aigcStudioBrand} size={size} />
}

/** CallFans Lite：单色标记，套一层语义色块，深色主题下由 .mono-brand-icon 反色 */
function CallfansLiteGlyph({ size }: { size: number }) {
  const inner = Math.round(size * 0.74)
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[24%] bg-soft ring-1 ring-line/60"
      style={{ width: size, height: size }}
    >
      <img
        src={callfansLiteBrand}
        width={inner}
        height={inner}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="mono-brand-icon select-none"
      />
    </span>
  )
}

export function AppGlyph({
  id,
  size = 44,
  icon
}: {
  id: AppId
  size?: number
  /** 本机安装包里读到的官方图标；有就优先用它，没有回退到内置图形 */
  icon?: AppIcon
}) {
  if (icon?.url) {
    // 自带底板的完整图标（Claude 的橙色圆角块）：直接圆角裁切
    if (icon.plated) {
      return (
        <img
          src={icon.url}
          width={size}
          height={size}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="shrink-0 rounded-[24%] object-contain select-none"
        />
      )
    }

    // 单色线条（ChatGPT 的花形）：套一层语义色块，深色主题下由 .mono-brand-icon 反色
    const inner = Math.round(size * 0.74)
    return (
      <span
        className="grid shrink-0 place-items-center rounded-[24%] bg-soft ring-1 ring-line/60"
        style={{ width: size, height: size }}
      >
        <img
          src={icon.url}
          width={inner}
          height={inner}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="mono-brand-icon select-none"
        />
      </span>
    )
  }

  return <BrandGlyph id={id} size={size} />
}

/** 内置图形：本机读不到官方图标时兜底（未安装、CLI 应用等） */
function BrandGlyph({ id, size = 44 }: { id: AppId; size?: number }) {
  if (id === 'chatgpt') return <ChatGptGlyph size={size} />
  if (id === 'claude-code') return <ClaudeCodeGlyph size={size} />
  if (id === 'deepseek') return <DeepSeekGlyph size={size} />
  if (id === 'loop') return <LoopGlyph size={size} />
  if (id === 'aigc-studio') return <AigcStudioGlyph size={size} />
  if (id === 'callfans-lite') return <CallfansLiteGlyph size={size} />
  return <ClaudeGlyph size={size} />
}
