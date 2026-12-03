/**
 * 读 PNG 的「不透明像素占比」，用来判断一个图标是否自带底板。
 *
 * 为什么要自己解 PNG：
 *   1. 主进程判断图标形态时，Electron 的 `nativeImage.toBitmap()` 是唯一现成手段，
 *      但它依赖 GUI 运行时，没法在单测里验证（本项目在 Windows 沙箱里连 Electron 都起不来）；
 *   2. sharp 是 devDependency，打包后的主进程用不了；
 *   3. 只需要 alpha 一个通道，用 node:zlib 解 IDAT 足够，约 80 行且完全可测。
 *
 * 只支持最常见的 8-bit PNG（灰度/RGB/RGBA/灰度+alpha）；遇到不支持的格式返回
 * undefined，调用方按文件名规则兜底，不会因为解不出来就报错。
 */
import { inflateSync } from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

interface Header {
  width: number
  height: number
  bitDepth: number
  colorType: number
  interlace: number
}

function readHeader(png: Buffer): Header | undefined {
  if (png.length < 8 || !png.subarray(0, 8).equals(SIGNATURE)) return undefined
  if (png.length < 33) return undefined
  // 签名 8 字节 + (长度4 + 类型4) 之后就是 IHDR 数据
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    bitDepth: png[24],
    colorType: png[25],
    interlace: png[28]
  }
}

/** 收集所有 IDAT 数据（大图会被拆成多块） */
function collectIdat(png: Buffer): Buffer | undefined {
  const parts: Buffer[] = []
  let offset = 8
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset)
    if (offset + 12 + length > png.length) return undefined
    const type = png.toString('ascii', offset + 4, offset + 8)
    if (type === 'IDAT') parts.push(png.subarray(offset + 8, offset + 8 + length))
    if (type === 'IEND') break
    offset += 12 + length
  }
  return parts.length > 0 ? Buffer.concat(parts) : undefined
}

/** 通道数：0 灰度 / 2 RGB / 4 灰度+alpha / 6 RGBA */
function channelsOf(colorType: number): number | undefined {
  if (colorType === 0) return 1
  if (colorType === 2) return 3
  if (colorType === 4) return 2
  if (colorType === 6) return 4
  return undefined
}

/**
 * 不透明像素（alpha > 200）的占比，0–1。
 * 无 alpha 通道的图（灰度 / RGB）直接返回 1——它一定是实心的。
 */
export function opaqueRatio(png: Buffer): number | undefined {
  const header = readHeader(png)
  if (!header) return undefined
  if (header.bitDepth !== 8 || header.interlace !== 0) return undefined

  const channels = channelsOf(header.colorType)
  if (!channels) return undefined
  if (header.width === 0 || header.height === 0) return undefined

  const idat = collectIdat(png)
  if (!idat) return undefined

  let raw: Buffer
  try {
    raw = inflateSync(idat)
  } catch {
    return undefined
  }

  const bpp = channels
  const stride = header.width * bpp
  if (raw.length < header.height * (stride + 1)) return undefined

  // 没有 alpha 通道：整张图都是实心的
  if (channels === 1 || channels === 3) return 1

  const hasAlpha = channels === 2 || channels === 4
  const alphaOffset = channels - 1

  const prev = Buffer.alloc(stride)
  const line = Buffer.alloc(stride)
  let opaque = 0
  let pos = 0

  for (let y = 0; y < header.height; y += 1) {
    const filter = raw[pos]
    pos += 1
    raw.copy(line, 0, pos, pos + stride)
    pos += stride

    // 反过滤：PNG 每行可以换一种过滤方式，必须逐字节还原才能拿到正确的 alpha
    for (let index = 0; index < stride; index += 1) {
      const left = index >= bpp ? line[index - bpp] : 0
      const up = prev[index]
      const upLeft = index >= bpp ? prev[index - bpp] : 0
      let value = line[index]

      switch (filter) {
        case 0:
          break
        case 1:
          value += left
          break
        case 2:
          value += up
          break
        case 3:
          value += (left + up) >> 1
          break
        case 4: {
          const estimate = left + up - upLeft
          const dLeft = Math.abs(estimate - left)
          const dUp = Math.abs(estimate - up)
          const dUpLeft = Math.abs(estimate - upLeft)
          value += dLeft <= dUp && dLeft <= dUpLeft ? left : dUp <= dUpLeft ? up : upLeft
          break
        }
        default:
          return undefined
      }
      line[index] = value & 0xff
    }

    if (hasAlpha) {
      for (let x = 0; x < header.width; x += 1) {
        if (line[x * bpp + alphaOffset] > 200) opaque += 1
      }
    } else {
      opaque += header.width
    }

    line.copy(prev)
  }

  return opaque / (header.width * header.height)
}
