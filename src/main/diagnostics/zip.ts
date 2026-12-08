/**
 * 最小 zip 写入器：只为「导出诊断包」服务。
 *
 * 为什么不引 archiver / adm-zip：
 *   安装包体积是硬指标（当前 107.9MB，asar 已压到 2.27MB），而诊断包只需要
 *   「几个文本文件 + 一个目录结构」。用 node:zlib 的 deflateRawSync + 手写
 *   三张表（本地头、中央目录、EOCD）足够，零依赖、可单测、行为可控。
 *
 * 限制（明确不做，避免误用）：
 *   - 不支持 ZIP64（单文件 < 4GB、条目 < 65535，诊断包远达不到）
 *   - 不支持加密、不支持流式写入（诊断包总量在 MB 级，一次性拼 buffer 即可）
 *   - 路径统一用 / 分隔，UTF-8 文件名（置 flag 0x0800）
 *   - **不写显式目录条目**：Windows 资源管理器解压会把 `logs/` 当成文件名
 *     并替换掉斜杠（解出 `logsX`）。目录由解压工具按文件路径自动创建。
 */

import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

export interface ZipEntry {
  /** 包内路径，用 / 分隔；末尾带 / 表示目录 */
  path: string
  /** 目录条目不需要内容 */
  data?: Buffer | string
}

const LOCAL_SIG = 0x04034b50
const CENTRAL_SIG = 0x02014b50
const EOCD_SIG = 0x06054b50
/** bit 11：文件名按 UTF-8 解释 */
const FLAG_UTF8 = 0x0800
const METHOD_DEFLATE = 8
const METHOD_STORE = 0


/** DOS 时间：秒只精确到 2，年份从 1980 起算 */
function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(date.getFullYear(), 1980)
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  }
}

/**
 * 压不压缩看收益：deflate 后不比原文小就存原文。
 * 日志是文本，压缩比通常 5~8 倍；已经压过的二进制（png 之类）不会被白折腾。
 */
function encode(data: Buffer): { body: Buffer; method: number } {
  if (data.length === 0) return { body: Buffer.alloc(0), method: METHOD_STORE }
  const deflated = deflateRawSync(data, { level: 9 })
  if (deflated.length >= data.length) return { body: data, method: METHOD_STORE }
  return { body: deflated, method: METHOD_DEFLATE }
}

export function createZip(entries: ZipEntry[], now: Date = new Date()): Buffer {
  const { time, date } = dosDateTime(now)
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  let count = 0

  for (const entry of entries) {
    // 目录条目一律跳过：见文件头注释（Windows 解压会把它解成 `logsX`）
    if (entry.path.endsWith('/')) continue
    const name = Buffer.from(entry.path, 'utf8')
    const raw = Buffer.from(entry.data ?? '')
    const { body, method } = encode(raw)
    const checksum = crc32(raw)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(LOCAL_SIG, 0)
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(FLAG_UTF8, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28) // extra length
    locals.push(local, name, body)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(CENTRAL_SIG, 0)
    central.writeUInt16LE(20, 4) // version made by
    central.writeUInt16LE(20, 6) // version needed
    central.writeUInt16LE(FLAG_UTF8, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(time, 12)
    central.writeUInt16LE(date, 14)
    central.writeUInt32LE(checksum, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30) // extra
    central.writeUInt16LE(0, 32) // comment
    central.writeUInt16LE(0, 34) // disk start
    central.writeUInt16LE(0, 36) // internal attrs
    central.writeUInt32LE(0, 38) // external attrs
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)

    offset += local.length + name.length + body.length
    count += 1
  }

  const centralBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(EOCD_SIG, 0)
  eocd.writeUInt16LE(0, 4) // this disk
  eocd.writeUInt16LE(0, 6) // disk with central dir
  eocd.writeUInt16LE(count, 8)
  eocd.writeUInt16LE(count, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20) // comment length

  return Buffer.concat([...locals, centralBuf, eocd])
}

/**
 * 读回 zip 内容：解析中央目录逐条解压。
 *
 * 只服务于自检与测试——导出的包必须能被自己读回来，才能断言
 * 「解包后搜不到明文」。真遇到第三方 zip 的复杂变体（ZIP64、加密）会直接抛错，
 * 这里不做兼容：本函数读的永远是自己 createZip 写的包。
 */
export function readZipEntries(buffer: Buffer): Array<{ path: string; text: string }> {
  if (buffer.length < 22) throw new Error('zip 长度不足，缺少 EOCD')
  const eocd = buffer.length - 22
  if (buffer.readUInt32LE(eocd) !== EOCD_SIG) throw new Error('EOCD 签名不匹配')

  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const items: Array<{ path: string; text: string }> = []

  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== CENTRAL_SIG) throw new Error('中央目录签名不匹配')
    const method = buffer.readUInt16LE(offset + 10)
    const compSize = buffer.readUInt32LE(offset + 20)
    const nameLen = buffer.readUInt16LE(offset + 28)
    const extraLen = buffer.readUInt16LE(offset + 30)
    const commentLen = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const path = buffer.toString('utf8', offset + 46, offset + 46 + nameLen)

    // 本地头的文件名与 extra 长度可能与中央目录不同，必须按本地头取数据起点
    const localNameLen = buffer.readUInt16LE(localOffset + 26)
    const localExtraLen = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const raw = buffer.subarray(dataStart, dataStart + compSize)
    const body = method === METHOD_DEFLATE ? inflateRawSync(raw) : Buffer.from(raw)

    items.push({ path, text: body.toString('utf8') })
    offset += 46 + nameLen + extraLen + commentLen
  }

  return items
}
