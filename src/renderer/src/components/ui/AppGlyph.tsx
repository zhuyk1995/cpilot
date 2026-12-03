/**
 * 应用品牌图标：概览卡片、侧边栏、详情页共用同一套，避免两处图标长不一样。
 * 每个 glyph 都自带底色方块；size 只控制方块边长，内部图案等比缩放。
 */
import type { AppIcon } from '@shared/local'
import type { AppId } from '../../types'

function ClaudeGlyph({ size }: { size: number }) {
  const scale = size / 44
  // 官方标记是橙色的八角星芒：长射线 + 短射线交替，端点圆角
  const rays = Array.from({ length: 8 }).map((_, index) => ({
    angle: index * 45,
    length: index % 2 === 0 ? 9.4 : 7.2,
    width: index % 2 === 0 ? 2 : 1.6
  }))

  return (
    <span
      className="grid shrink-0 place-items-center rounded-[27%] bg-[#D97757]"
      style={{ width: size, height: size }}
    >
      <svg width={24 * scale} height={24 * scale} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {rays.map((ray) => (
          <line
            key={ray.angle}
            x1="12"
            y1="12"
            x2="12"
            y2={12 - ray.length}
            stroke="#fff"
            strokeWidth={ray.width}
            strokeLinecap="round"
            transform={`rotate(${ray.angle} 12 12)`}
          />
        ))}
        <circle cx="12" cy="12" r="1.5" fill="#fff" />
      </svg>
    </span>
  )
}

function ChatGptGlyph({ size }: { size: number }) {
  const scale = size / 44
  // 官方标记是闭合的六向结；这里用两个交叠的三角近似它的轮廓，等比不变形
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[27%] bg-[#17140F] ring-1 ring-line"
      style={{ width: size, height: size }}
    >
      <svg width={23 * scale} height={23 * scale} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3.2l7.6 4.4v8.8L12 20.8 4.4 16.4V7.6L12 3.2z" stroke="#fff" strokeWidth="1.3" strokeLinejoin="round" />
        <path d="M12 7.1l4.2 2.4v4.9L12 16.9 7.8 14.4V9.5L12 7.1z" stroke="#fff" strokeWidth="1.1" strokeLinejoin="round" opacity="0.75" />
        <path d="M12 3.2v3.9M19.6 7.6l-3.4 1.9M19.6 16.4l-3.4-1.9M12 20.8v-3.9M4.4 16.4l3.4 1.9M4.4 7.6l3.4 1.9" stroke="#fff" strokeWidth="1" strokeLinecap="round" opacity="0.6" />
      </svg>
    </span>
  )
}

function ClaudeCodeGlyph({ size }: { size: number }) {
  const scale = size / 44
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[27%] bg-[#17140F] ring-1 ring-line"
      style={{ width: size, height: size }}
    >
      <span className="font-mono font-bold tracking-tight text-orange" style={{ fontSize: 12 * scale }}>
        &gt;_
      </span>
    </span>
  )
}

function DeepSeekGlyph({ size }: { size: number }) {
  const scale = size / 44
  // DeepSeek 的官方形象是蓝鲸：用尾鳍 + 身体的极简剪影，避免用文字块冒充 logo
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[27%] bg-[#4D6BFE]"
      style={{ width: size, height: size }}
    >
      <svg width={24 * scale} height={24 * scale} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M3.6 13.4c2.2-3.6 5.2-5.5 8.9-5.5 2.6 0 4.6.9 6.1 2.6-1.2.2-2 .8-2.4 1.7 1.4.3 2.4 1 3 2.1-2.5.7-4.9.4-7.3-.8-1.5-.8-2.9-1.2-4.2-1.2-1.5 0-2.8.4-4.1 1.1z"
          fill="#fff"
        />
        <path d="M9.2 15.9c1.6.9 3.3 1.4 5.1 1.4-1 1-2.3 1.6-3.9 1.6-.9 0-1.6-.3-2.1-.9.5-.6.8-1.3.9-2.1z" fill="#fff" opacity="0.85" />
      </svg>
    </span>
  )
}

function LoopGlyph({ size }: { size: number }) {
  const scale = size / 44
  // Loop 安装包里只有 NSIS 通用安装图标，没有品牌图；用循环箭头作为可辨识的中性标记
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[27%] bg-[#1F6F5C]"
      style={{ width: size, height: size }}
    >
      <svg width={24 * scale} height={24 * scale} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M19 8.5A7.6 7.6 0 0 0 6.4 7.1L4.4 9"
          stroke="#fff"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path d="M4.4 4.9v4.1h4.1" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path
          d="M5 15.5a7.6 7.6 0 0 0 12.6 1.4l2-1.9"
          stroke="#fff"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path d="M19.6 19.1V15h-4.1" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}

function AigcStudioGlyph({ size }: { size: number }) {
  const scale = size / 44
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[27%] bg-[#6D5AE6]"
      style={{ width: size, height: size }}
    >
      <svg width={24 * scale} height={24 * scale} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 3.4 13.9 9.1 19.6 11l-5.7 1.9L12 18.6l-1.9-5.7L4.4 11l5.7-1.9Z"
          fill="#fff"
        />
        <circle cx="18.6" cy="4.8" r="1.3" fill="#fff" opacity="0.75" />
      </svg>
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
  /** 本机安装包里读到的官方图标；有就优先用它，没有回退到下面的内置图形 */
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
          className="shrink-0 rounded-[27%] object-contain select-none"
        />
      )
    }

    // 单色线条（ChatGPT 的花形）：套一层语义色块，深色主题下由 .mono-brand-icon 反色
    const inner = Math.round(size * 0.74)
    return (
      <span
        className="grid shrink-0 place-items-center rounded-[27%] bg-soft ring-1 ring-line/60"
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
