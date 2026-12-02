import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'

/**
 * 应用图标：橙色 C + 三个应用方块。
 *
 * 按设计稿（1536×1536 的位图）重绘成矢量：位图四角是白底，直接塞进安装包会在
 * 浅色桌面上留一圈白边；重绘后四角透明，颜色与比例仍按稿子量出来的数值。
 *
 * 量出来的参数（换算到 1024 画布）：
 * - 底色：#FDA324 → #F3740F 的竖向渐变（略偏左下）
 * - C：外半径 333、环宽 154，缺口在右下（69° → 345°，约 84°）
 * - 三个方块：浅蓝 #B4E1FE / 米白 #FEF5EE / 浅紫 #DAA2FD，卡在 C 的开口处
 */

const SIZE = 1024
/** 方块圆角：稿子约 19% */
const RADIUS = 195

/** C 的圆心与环半径 */
const CX = 483
const CY = 511
const RING = 251
const BAND = 154
const START = 50
const END = 336

const rad = (deg) => (deg * Math.PI) / 180
const point = (deg) => [CX + Math.cos(rad(deg)) * RING, CY + Math.sin(rad(deg)) * RING]
const [x1, y1] = point(START)
const [x2, y2] = point(END)

/** 三个应用方块：尺寸、位置、颜色都按稿子 */
const TILES = [
  { x: 567, y: 597, size: 94, color: '#B4E1FE' },
  { x: 680, y: 597, size: 94, color: '#FEF5EE' },
  { x: 736, y: 708, size: 110, color: '#DAA2FD' }
]

const tiles = TILES.map(
  (tile) =>
    `<rect x="${tile.x}" y="${tile.y}" width="${tile.size}" height="${tile.size}"
       rx="${Math.round(tile.size * 0.3)}" fill="${tile.color}" filter="url(#tileShadow)"/>`
).join('\n    ')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs>
    <linearGradient id="bg" x1="0.1" y1="0" x2="0.45" y2="1">
      <stop offset="0" stop-color="#FDA324"/>
      <stop offset="0.55" stop-color="#FB8C17"/>
      <stop offset="1" stop-color="#F3740F"/>
    </linearGradient>
    <filter id="cShadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="4" dy="10" stdDeviation="12" flood-color="#9C3E05" flood-opacity="0.22"/>
    </filter>
    <filter id="tileShadow" x="-40%" y="-40%" width="180%" height="180%">
      <feDropShadow dx="3" dy="8" stdDeviation="9" flood-color="#9C3E05" flood-opacity="0.22"/>
    </filter>
  </defs>

  <rect width="${SIZE}" height="${SIZE}" rx="${RADIUS}" fill="url(#bg)"/>

  <path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${RING} ${RING} 0 1 1 ${x2.toFixed(1)} ${y2.toFixed(1)}"
        fill="none" stroke="#FFFFFF" stroke-width="${BAND}" stroke-linecap="round" filter="url(#cShadow)"/>

  ${tiles}
</svg>`

await mkdir('build', { recursive: true })
await sharp(Buffer.from(svg)).resize(SIZE, SIZE).png().toFile('build/icon.png')
console.log('[gen-icon] build/icon.png generated')

if (process.argv.includes('--preview')) {
  const dir = 'build/icon-preview'
  await mkdir(dir, { recursive: true })
  for (const size of [256, 128, 64, 48, 32, 24, 16]) {
    await sharp(Buffer.from(svg)).resize(size, size).png().toFile(`${dir}/icon-${size}.png`)
  }
  console.log(`[gen-icon] preview in ${dir}`)
}
