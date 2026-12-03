#!/usr/bin/env node
/**
 * 把 ICO 里最大的一张位图转成 PNG（纯 Node，不依赖 sharp / 系统 API）。
 * 支持 32/24/8/4 位 BITMAPINFOHEADER，自动应用调色板与 AND 掩码透明度。
 *
 * 用法：node scripts/ico-to-png.mjs <输入.ico> <输出.png> [目标尺寸]
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const [input, output, sizeArg] = process.argv.slice(2)
if (!input || !output) {
  console.error('用法：node scripts/ico-to-png.mjs <输入.ico> <输出.png> [目标尺寸]')
  process.exit(2)
}

const u16 = (b, o) => b.readUInt16LE(o)
const u32 = (b, o) => b.readUInt32LE(o)
const ico = readFileSync(input)
const count = u16(ico, 4)

let best = null
for (let i = 0; i < count; i += 1) {
  const entry = 6 + i * 16
  const width = ico[entry] || 256
  const height = ico[entry + 1] || 256
  const offset = u32(ico, entry + 12)
  const bytes = u32(ico, entry + 8)
  if (!best || width * height > best.width * best.height) {
    best = { width, height, offset, bytes }
  }
}
if (!best) throw new Error('ICO 里没有图像')

const b = ico.subarray(best.offset, best.offset + best.bytes)

// 256×256 的条目在 ICO 里通常是直接内嵌 PNG（不是 DIB），原样写出即可
if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') {
  writeFileSync(output, b)
  console.log(`已提取 PNG 条目：${best.width}×${best.height}，${b.length} 字节`)
  process.exit(0)
}

const headerSize = u32(b, 0)
if (headerSize !== 40) throw new Error(`不支持的 DIB 头大小：${headerSize}`)
const width = Math.abs(b.readInt32LE(4))
const height = Math.abs(b.readInt32LE(8))
const bpp = u16(b, 14)
const compression = u32(b, 16)
if (compression !== 0) throw new Error(`不支持压缩位图：compression=${compression}`)

const strides = Math.floor((width * bpp + 31) / 32) * 4
const paletteCount = bpp <= 8 ? (u32(b, 32) || 2 ** bpp) : 0
const paletteStart = headerSize
const xorStart = paletteStart + paletteCount * 4
const andStride = Math.floor((width + 31) / 32) * 4
const andStart = xorStart + strides * height

const palette = []
for (let i = 0; i < paletteCount; i += 1) {
  const p = paletteStart + i * 4
  palette.push([b[p + 2], b[p + 1], b[p], 255])
}

/** 目标像素像素：ICO 里自下而上存储 */
const pixels = Buffer.alloc(width * height * 4)
for (let y = 0; y < height; y += 1) {
  const sourceY = height - 1 - y
  const xorRow = xorStart + sourceY * strides
  const andRow = andStart + sourceY * andStride
  for (let x = 0; x < width; x += 1) {
    let r = 0
    let g = 0
    let blue = 0
    let alpha = 255
    if (bpp === 32) {
      const p = xorRow + x * 4
      blue = b[p]
      g = b[p + 1]
      r = b[p + 2]
      alpha = b[p + 3]
    } else if (bpp === 24) {
      const p = xorRow + x * 3
      blue = b[p]
      g = b[p + 1]
      r = b[p + 2]
    } else if (bpp === 8 || bpp === 4) {
      const shift = bpp === 8 ? 0 : (x % 2 === 0 ? 4 : 0)
      const index = bpp === 8 ? b[xorRow + x] : (b[xorRow + Math.floor(x / 2)] >> shift) & 0x0f
      ;[r, g, blue] = palette[index] ?? [0, 0, 0]
    }
    if (andStart + height * andStride <= b.length) {
      const mask = b[andRow + Math.floor(x / 8)] & (0x80 >> (x % 8))
      if (mask) alpha = 0
    }
    const target = (y * width + x) * 4
    pixels[target] = r
    pixels[target + 1] = g
    pixels[target + 2] = blue
    pixels[target + 3] = alpha
  }
}

/** 最近邻缩放到目标尺寸 */
const targetSize = sizeArg ? Number(sizeArg) : width
const scaled = Buffer.alloc(targetSize * targetSize * 4)
for (let y = 0; y < targetSize; y += 1) {
  for (let x = 0; x < targetSize; x += 1) {
    const srcX = Math.min(width - 1, Math.floor((x * width) / targetSize))
    const srcY = Math.min(height - 1, Math.floor((y * height) / targetSize))
    const from = (srcY * width + srcX) * 4
    const to = (y * targetSize + x) * 4
    scaled.set(pixels.subarray(from, from + 4), to)
  }
}

/** 手写最小 PNG：IHDR + IDAT + IEND */
function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([length, body, crc])
}

let crcTable = null
function crc32(buffer) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n += 1) {
      let c = n
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const raw = Buffer.alloc(targetSize * (targetSize * 4 + 1))
for (let y = 0; y < targetSize; y += 1) {
  const rowStart = y * (targetSize * 4 + 1)
  raw[rowStart] = 0
  scaled.copy(raw, rowStart + 1, y * targetSize * 4, (y + 1) * targetSize * 4)
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(targetSize, 0)
ihdr.writeUInt32BE(targetSize, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])
writeFileSync(output, png)
console.log(`PNG 已写出：${output}（${targetSize}x${targetSize}，${png.length} 字节）`)
