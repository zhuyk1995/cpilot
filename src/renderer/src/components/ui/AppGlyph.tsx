/**
 * 应用品牌图标：概览卡片、侧边栏、详情页、更新弹窗共用同一套，避免同一个应用长两种样子。
 *
 * 图案一律取官方矢量路径（见 brand-paths.ts），不再手绘近似；底色取各品牌主色，
 * 标记统一留白。Loop / AIGC Studio 没有公开的官方标记，保持中性的自绘图形。
 */
import type { ReactNode } from 'react'
import type { AppIcon } from '@shared/local'
import type { AppId } from '../../types'
import { BRAND_PATHS } from './brand-paths'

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

function LoopGlyph({ size }: { size: number }) {
  const scale = size / 44
  // Loop 安装包里只有 NSIS 通用图标，没有品牌图；保持中性循环箭头，不冒充别的品牌
  return (
    <Tile size={size} bg="#1F6F5C">
      <svg width={24 * scale} height={24 * scale} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M19 8.5A7.6 7.6 0 0 0 6.4 7.1L4.4 9" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        <path d="M4.4 4.9v4.1h4.1" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M5 15.5a7.6 7.6 0 0 0 12.6 1.4l2-1.9" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        <path d="M19.6 19.1V15h-4.1" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Tile>
  )
}

function AigcStudioGlyph({ size }: { size: number }) {
  const scale = size / 44
  return (
    <Tile size={size} bg="#6D5AE6">
      <svg width={24 * scale} height={24 * scale} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3.4 13.9 9.1 19.6 11l-5.7 1.9L12 18.6l-1.9-5.7L4.4 11l5.7-1.9Z" fill="#fff" />
        <circle cx="18.6" cy="4.8" r="1.3" fill="#fff" opacity="0.75" />
      </svg>
    </Tile>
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
  return <ClaudeGlyph size={size} />
}
