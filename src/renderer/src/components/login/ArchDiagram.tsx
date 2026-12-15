const CX = 210
const CY = 236
/**
 * 横向比纵向宽：五段等宽扇形里最长的标签是 "AIGC Studio"。
 * 外半径 176 时它 14px 就压出斜边（实测余量 -2.1px）；
 * 加宽到 196 后余量 6.3px，且最远点 192 仍在 420 宽的 viewBox 内，不会裁切。
 */
const R_OUT_X = 196
const R_OUT_Y = 229
const R_IN_X = 96
const R_IN_Y = 116

/** 扇形从 START 逆时针扫到 END（0° 在正右方，逆时针为正） */
const START = 196
const END = -12
/** 段与段之间的留白角度 */
const GAP = 4

interface Segment {
  label: string
  accent?: boolean
}

/**
 * 五段等宽：标签长短不一（AIGC Studio / 密钥），
 * 宽度不齐会让长标签压出扇形边界，看着像排版事故。
 * 密钥段是唯一橙色的一段——它是这个图想说的那件事。
 */
const SEGMENTS: Segment[] = [
  { label: 'Loop' },
  { label: 'AIGC Studio' },
  { label: '密钥', accent: true },
  { label: 'ChatGPT' },
  { label: 'Lite' }
]

/** 标签字号：14px 在加宽后的扇形里留 6px 余量；15px 只剩 3px，字再长一点就压边 */
const LABEL_SIZE = 14

const SWEEP = START - END
const SEG_ANGLE = (SWEEP - GAP * (SEGMENTS.length - 1)) / SEGMENTS.length

function bounds(index: number): { from: number; to: number } {
  const from = START - index * (SEG_ANGLE + GAP)
  return { from, to: from - SEG_ANGLE }
}

function point(rx: number, ry: number, degree: number): [number, number] {
  const rad = (degree * Math.PI) / 180
  return [CX + rx * Math.cos(rad), CY - ry * Math.sin(rad)]
}

function sectorPath(from: number, to: number): string {
  const [x1, y1] = point(R_OUT_X, R_OUT_Y, from)
  const [x2, y2] = point(R_OUT_X, R_OUT_Y, to)
  const [x3, y3] = point(R_IN_X, R_IN_Y, to)
  const [x4, y4] = point(R_IN_X, R_IN_Y, from)
  return `M${x1} ${y1} A${R_OUT_X} ${R_OUT_Y} 0 0 1 ${x2} ${y2} L${x3} ${y3} A${R_IN_X} ${R_IN_Y} 0 0 0 ${x4} ${y4} Z`
}

export function ArchDiagram() {
  return (
    <svg
      viewBox="0 0 420 248"
      preserveAspectRatio="xMidYMid meet"
      className="h-auto w-full max-w-[420px]"
      role="img"
      aria-label="Loop、AIGC Studio、ChatGPT、Lite 与密钥的接入示意"
    >
      <defs>
        <clipPath id="arch-clip">
          <rect x="0" y="0" width="420" height={CY} />
        </clipPath>
      </defs>

      <path
        d={`M${CX - R_IN_X} ${CY} A${R_IN_X} ${R_IN_Y} 0 0 1 ${CX + R_IN_X} ${CY} Z`}
        fill="var(--color-figure-base)"
      />

      <g clipPath="url(#arch-clip)">
        {SEGMENTS.map((segment, index) => {
          const { from, to } = bounds(index)
          const mid = (from + to) / 2
          const [labelX, labelY] = point((R_IN_X + R_OUT_X) / 2, (R_IN_Y + R_OUT_Y) / 2, mid)
          return (
            <g key={segment.label}>
              <path
                d={sectorPath(from, to)}
                fill={segment.accent ? 'var(--color-orange)' : 'var(--color-figure)'}
              />
              <text
                x={labelX}
                y={labelY}
                textAnchor="middle"
                dominantBaseline="middle"
                fill={segment.accent ? 'var(--color-on-orange)' : 'var(--color-figure-ink)'}
                fontSize={LABEL_SIZE}
                fontWeight="600"
                style={{ fontFamily: 'inherit' }}
              >
                {segment.label}
              </text>
            </g>
          )
        })}
      </g>

      <line x1="12" y1={CY} x2="408" y2={CY} stroke="var(--color-line)" strokeWidth="1" />
    </svg>
  )
}
