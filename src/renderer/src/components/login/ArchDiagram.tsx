const CX = 210
const CY = 236
const R_OUT_X = 176
const R_OUT_Y = 229
const R_IN_X = 96
const R_IN_Y = 116

interface Segment {
  from: number
  to: number
  label: string
  accent?: boolean
}

const SEGMENTS: Segment[] = [
  { from: 196, to: 154, label: 'Claude' },
  { from: 150, to: 118, label: 'Cowork' },
  { from: 114, to: 70, label: '密钥', accent: true },
  { from: 66, to: 34, label: 'Claude Code' },
  { from: 30, to: -12, label: 'ChatGPT' }
]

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
      aria-label="Claude、ChatGPT、Claude Code 与密钥的接入示意"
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
        {SEGMENTS.map((segment) => {
          const mid = (segment.from + segment.to) / 2
          const [labelX, labelY] = point((R_IN_X + R_OUT_X) / 2, (R_IN_Y + R_OUT_Y) / 2, mid)
          return (
            <g key={segment.label}>
              <path
                d={sectorPath(segment.from, segment.to)}
                fill={segment.accent ? 'var(--color-orange)' : 'var(--color-figure)'}
              />
              <text
                x={labelX}
                y={labelY}
                textAnchor="middle"
                dominantBaseline="middle"
                fill={segment.accent ? 'var(--color-on-orange)' : 'var(--color-figure-ink)'}
                fontSize="15"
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