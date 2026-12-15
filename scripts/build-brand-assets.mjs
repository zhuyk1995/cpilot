/**
 * 生成 src/renderer/src/assets/brand 下的位图图标。
 *
 * 只有 Claude / ChatGPT / Claude Code / DeepSeek 有公开的矢量标记（brand-paths.ts）。
 * 另外三个应用没有：Loop 和 AIGC Studio 直接取它们自己的图标文件，
 * CallFans Lite 只有一张白底黑标的位图，需要抠成透明单色标记。
 *
 * 运行：node scripts/build-brand-assets.mjs [源图目录]
 * 源图按 <id>.png 命名放在目录里；不给目录则只重算已经存在的位图。
 *
 * 输出统一 256×256：
 *   - 自带底板的（loop / aigc-studio）：裁到内容边界、正方形化，圆角烘进 alpha 通道。
 *     烘进去而不是靠 CSS，是因为源图自带的浅色角在深色背景上会露出一圈白边。
 *   - 单色的（callfans-lite）：白底黑标 → 透明底黑标，颜色压成纯黑，
 *     由 .mono-brand-icon 在深色主题下反色。
 */
import { writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const OUT_DIR = 'src/renderer/src/assets/brand'
const SIZE = 256
/** 与界面上的 rounded-[24%] 保持一致 */
const RADIUS_RATIO = 0.24

/** 自带底板的完整图标 */
const PLATED = ['loop', 'aigc-studio']
/** 白底黑标，需要抠图 */
const MONO = ['callfans-lite']

async function loadRgba(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height, channels: info.channels }
}

/** 与左上角像素不同的最小包围盒；图标四周的留白不能留到输出里 */
function contentBox({ data, width, height, channels }) {
  const bg = [data[0], data[1], data[2]]
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels
      const diff =
        Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2])
      if (diff > 18) {
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }

  if (maxX < 0) throw new Error('图标里找不到内容：整张图都是同一个颜色')
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

/** 圆角矩形遮罩，作为 alpha 通道叠上去 */
function roundedMaskSvg(size) {
  const r = Math.round(size * RADIUS_RATIO)
  return Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="${size}" height="${size}" rx="${r}" ry="${r}" fill="#fff"/></svg>`
  )
}

async function buildPlated(id, src) {
  const raw = await loadRgba(src)
  const box = contentBox(raw)

  const square = await sharp(src)
    .ensureAlpha()
    .extract(box)
    .resize(SIZE, SIZE, { fit: 'fill', kernel: 'lanczos3' })
    .toBuffer()

  // dest-in：遮罩里的不透明度相乘，四角因此变透明
  const out = await sharp(square)
    .composite([{ input: roundedMaskSvg(SIZE), blend: 'dest-in' }])
    .png({ compressionLevel: 9 })
    .toBuffer()

  await writeFile(path.join(OUT_DIR, `${id}.png`), out)
  return `${id}: 裁切 ${box.width}×${box.height} → ${SIZE}×${SIZE}，圆角已烘入`
}

async function buildMono(id, src) {
  const raw = await loadRgba(src)
  const box = contentBox(raw)
  const { data, channels } = raw

  // 正方形化并留边：圆角裁切不能啃到笔画
  const side = Math.max(box.width, box.height)
  const pad = Math.round(side * 0.07)
  const canvas = side + pad * 2

  // 直接铺一张「纯黑 + 亮度取反作 alpha」的 RGBA 画布：
  // 白底亮度 255 → alpha 0（透明），黑标亮度 0 → alpha 255（不透明）
  const rgba = Buffer.alloc(canvas * canvas * 4)
  const offsetX = pad + Math.floor((side - box.width) / 2)
  const offsetY = pad + Math.floor((side - box.height) / 2)

  for (let y = 0; y < box.height; y += 1) {
    for (let x = 0; x < box.width; x += 1) {
      const i = ((y + box.top) * raw.width + (x + box.left)) * channels
      const lum = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000
      const o = ((y + offsetY) * canvas + (x + offsetX)) * 4
      rgba[o] = 0
      rgba[o + 1] = 0
      rgba[o + 2] = 0
      rgba[o + 3] = Math.round(255 - lum)
    }
  }

  const out = await sharp(rgba, { raw: { width: canvas, height: canvas, channels: 4 } })
    .resize(SIZE, SIZE, { fit: 'fill', kernel: 'lanczos3' })
    .png({ compressionLevel: 9 })
    .toBuffer()

  await writeFile(path.join(OUT_DIR, `${id}.png`), out)
  return `${id}: 抠图 ${box.width}×${box.height} → ${SIZE}×${SIZE}，透明单色标记`
}

async function main() {
  const srcDir = process.argv[2]
  await mkdir(OUT_DIR, { recursive: true })

  const done = []
  for (const id of PLATED) {
    const src = srcDir ? path.join(srcDir, `${id}.png`) : null
    if (src && existsSync(src)) done.push(await buildPlated(id, src))
  }
  for (const id of MONO) {
    const src = srcDir ? path.join(srcDir, `${id}.png`) : null
    if (src && existsSync(src)) done.push(await buildMono(id, src))
  }

  if (done.length === 0) {
    console.log(`没有找到源图。用法：node scripts/build-brand-assets.mjs <目录>（需含 ${[...PLATED, ...MONO].map((i) => i + '.png').join(' / ')}）`)
    return
  }
  for (const line of done) console.log(line)
}

await main()
