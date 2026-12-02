import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'

/**
 * 应用图标：钥匙孔。
 *
 * 为什么不是字母：早期版本是橙色圆角方块里一个白色「C」，放到桌面/任务栏上读起来
 * 就是一个字母，既不像应用也不像品牌。钥匙孔跟产品做的事（一次登录，所有应用直接可用）
 * 同义，剪影干净，16–32px 下也不会糊。
 *
 * 形状要点：圆头不能太大、柄要接近平行并微微外扩、底部收成平口——
 * 否则在小尺寸下会被误读成「地图定位针」。
 *
 * 底色：米白纸感 + 品牌橙钥匙孔（不是橙色大色块）。浅色桌面上靠一圈 13% 的
 * 细描边交代边界，深色任务栏上靠米白方块跳出，两边的观感都成立。
 */

const SIZE = 1024
/** 22%：Windows 大图标与 macOS 的圆角观感之间折中 */
const RADIUS = 228
const CENTER = SIZE / 2
/** 整体上移一点做视觉居中（剪影重心偏下） */
const OFFSET_Y = -18

const HEAD_R = 138
const HEAD_CY = 404 + OFFSET_Y
/** 柄：上接圆头、下到底部平口，两侧微微外扩 */
const STEM_TOP = 470 + OFFSET_Y
const STEM_BOTTOM = 792 + OFFSET_Y
const STEM_HALF_TOP = 56
const STEM_HALF_BOTTOM = 110
const STEM_FOOT = 44

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="#FCF8F1"/>
      <stop offset="1" stop-color="#EEE4D5"/>
    </linearGradient>
  </defs>
  <rect width="${SIZE}" height="${SIZE}" rx="${RADIUS}" fill="url(#bg)"/>
  <rect x="6" y="6" width="${SIZE - 12}" height="${SIZE - 12}" rx="${RADIUS - 6}"
        fill="none" stroke="rgba(20,18,15,0.13)" stroke-width="4"/>
  <circle cx="${CENTER}" cy="${HEAD_CY}" r="${HEAD_R}" fill="#C2552D"/>
  <path d="M ${CENTER - STEM_HALF_TOP} ${STEM_TOP}
           L ${CENTER - STEM_HALF_BOTTOM} ${STEM_BOTTOM - STEM_FOOT}
           Q ${CENTER - STEM_HALF_BOTTOM - 6} ${STEM_BOTTOM} ${CENTER - STEM_HALF_BOTTOM + 60} ${STEM_BOTTOM}
           L ${CENTER + STEM_HALF_BOTTOM - 60} ${STEM_BOTTOM}
           Q ${CENTER + STEM_HALF_BOTTOM + 6} ${STEM_BOTTOM} ${CENTER + STEM_HALF_BOTTOM} ${STEM_BOTTOM - STEM_FOOT}
           L ${CENTER + STEM_HALF_TOP} ${STEM_TOP} Z"
        fill="#C2552D"/>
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
