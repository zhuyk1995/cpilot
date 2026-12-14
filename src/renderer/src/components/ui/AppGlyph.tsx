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
import loopBrand from '../../assets/brand/loop.png'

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
  // Loop 是 Tauri 应用，安装目录里没有独立图标文件；
  // 这张 256×256 PNG 是从它自己的 echo-hand.exe 里提取的（scripts/extract-exe-icon.mjs），
  // 自带黑色圆角底板，所以不再套 Tile。
  return (
    <img
      src={loopBrand}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="shrink-0 rounded-[24%] object-contain select-none"
    />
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

/** CallFans Lite 没有公开标记：云机/设备管理的中性图形（手机轮廓 + 信号弧） */
function CallfansLiteGlyph({ size }: { size: number }) {
  const scale = size / 44
  return (
    <Tile size={size} bg="#0A84FF">
      <svg width={24 * scale} height={24 * scale} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="6.2" y="3" width="8.4" height="15.4" rx="1.9" stroke="#fff" strokeWidth="1.6" />
        <path d="M6.2 15.2h8.4" stroke="#fff" strokeWidth="1.6" />
        <circle cx="10.4" cy="16.6" r="0.9" fill="#fff" />
        <path
          d="M17.2 8.2c1.5 1.1 1.5 3.5 0 4.6M19.3 6.4c2.6 2 2.6 6 0 8"
          stroke="#fff"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.85"
        />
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
  if (id === 'callfans-lite') return <CallfansLiteGlyph size={size} />
  return <ClaudeGlyph size={size} />
}
