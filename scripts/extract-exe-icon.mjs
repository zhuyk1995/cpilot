#!/usr/bin/env node
/**
 * 从 Windows PE 文件（exe/dll）里提取主图标，输出 .ico。
 * 纯 Node 实现，不依赖 7z / PowerShell / .NET，适合在沙箱里解析安装包。
 *
 * 用法：
 *   node scripts/extract-exe-icon.mjs <exe路径> <输出.ico>
 *
 * 只取 RT_GROUP_ICON 的第一个条目对应的 RT_ICON 位图（应用主图标）。
 * 取不到时以非零码退出，调用方可以回退到手绘占位图。
 */

import { readFileSync, writeFileSync } from 'node:fs'

const [input, output] = process.argv.slice(2)
if (!input || !output) {
  console.error('用法：node scripts/extract-exe-icon.mjs <exe路径> <输出.ico>')
  process.exit(2)
}

const buf = readFileSync(input)
const u16 = (offset) => buf.readUInt16LE(offset)
const u32 = (offset) => buf.readUInt32LE(offset)

function fail(message) {
  console.error(`✖ ${message}`)
  process.exit(1)
}

if (buf.toString('latin1', 0, 2) !== 'MZ') fail('不是 PE 文件（缺少 MZ 头）')
const pe = u32(0x3c)
if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') fail('不是 PE 文件（缺少 PE 签名）')

const sectionCount = u16(pe + 6)
const optionalSize = u16(pe + 20)
const optional = pe + 24
const magic = u16(optional)
const dataDirectories = optional + (magic === 0x20b ? 112 : 96)
const resourceRva = u32(dataDirectories + 2 * 8)
const resourceSize = u32(dataDirectories + 2 * 8 + 4)
if (!resourceRva || !resourceSize) fail('PE 没有资源段，无法提取图标')

const sections = []
for (let index = 0; index < sectionCount; index += 1) {
  const offset = optional + optionalSize + index * 40
  sections.push({
    name: buf.toString('latin1', offset, offset + 8).replace(/\0+$/, ''),
    virtualSize: u32(offset + 8),
    virtualAddress: u32(offset + 12),
    rawSize: u32(offset + 16),
    rawPointer: u32(offset + 20)
  })
}

function rvaToOffset(rva) {
  const section = sections.find(
    (item) => rva >= item.virtualAddress && rva < item.virtualAddress + Math.max(item.virtualSize, item.rawSize)
  )
  if (!section) fail(`RVA ${rva} 不在任何段内`)
  return section.rawPointer + (rva - section.virtualAddress)
}

/**
 * 读资源目录，返回条目列表；id 为数字标识，isDir 表示下一级子目录。
 * 注意：资源目录条目里的 OffsetToData 是相对资源段起点的偏移，不是绝对 RVA。
 */
function readDirectory(offsetFromResourceStart) {
  const offset = rvaToOffset(resourceRva + offsetFromResourceStart)
  const named = u16(offset + 12)
  const ids = u16(offset + 14)
  const entries = []
  for (let index = 0; index < named + ids; index += 1) {
    const item = offset + 16 + index * 8
    const id = u32(item)
    const target = u32(item + 4)
    entries.push({ id, isDir: Boolean(target & 0x80000000), target: target & 0x7fffffff })
  }
  return entries
}

/** type → name → language 三层，取语言层的数据 RVA/size */
function dataOf(typeId) {
  const root = readDirectory(0)
  const typeEntry = root.find((item) => item.id === typeId && item.isDir)
  if (!typeEntry) return undefined
  const nameEntry = readDirectory(typeEntry.target).find((item) => item.isDir)
  if (!nameEntry) return undefined
  const langEntry = readDirectory(nameEntry.target).find((item) => !item.isDir)
  if (!langEntry) return undefined
  const offset = rvaToOffset(resourceRva + langEntry.target)
  return { rva: u32(offset), size: u32(offset + 4) }
}

const group = dataOf(14) // RT_GROUP_ICON
if (!group) fail('RT_GROUP_ICON 资源缺失')

const groupOffset = rvaToOffset(group.rva)
const groupCount = u16(groupOffset + 4)
/** GRPICONDIRENTRY：宽/高/色数/保留(4) + planes(2) + bitCount(2) + bytesInRes(4) + nID(2) */
const entries = []
for (let index = 0; index < groupCount; index += 1) {
  const entry = groupOffset + 6 + index * 14
  entries.push({
    width: buf[entry] || 256,
    height: buf[entry + 1] || 256,
    colorCount: buf[entry + 2],
    planes: u16(entry + 4),
    bitCount: u16(entry + 6),
    bytes: u32(entry + 8),
    id: u16(entry + 12)
  })
}
// 取最大的一张作为主图标（组里第一张往往只是 16x16）
const best = entries.sort((a, b) => b.width * b.height - a.width * a.height)[0]
if (!best) fail('图标组是空的')

const root = readDirectory(0)
const iconType = root.find((item) => item.id === 3 && item.isDir) // RT_ICON
if (!iconType) fail('RT_ICON 资源缺失')
const iconName = readDirectory(iconType.target).find((item) => item.isDir && item.id === best.id)
if (!iconName) fail(`找不到 ID=${best.id} 的图标位图`)
const iconLang = readDirectory(iconName.target).find((item) => !item.isDir)
if (!iconLang) fail('图标位图缺少语言条目')
const dataOffset = rvaToOffset(resourceRva + iconLang.target)
const bitmapOffset = rvaToOffset(u32(dataOffset))
const image = buf.subarray(bitmapOffset, bitmapOffset + u32(dataOffset + 4))

// ICO 头 6 字节 + 目录项 16 字节 + 原始位图数据
const header = Buffer.alloc(22)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(1, 4)
header[6] = best.width === 256 ? 0 : best.width
header[7] = best.height === 256 ? 0 : best.height
header[8] = best.colorCount
header.writeUInt16LE(best.planes, 10)
header.writeUInt16LE(best.bitCount, 12)
header.writeUInt32LE(image.length, 14)
header.writeUInt32LE(22, 18)
writeFileSync(output, Buffer.concat([header, image]))

const width = best.width
const height = best.height

console.log(`图标已提取：${output}`)
console.log(`  尺寸 ${width}x${height}，色深 ${best.bitCount}，大小 ${image.length} 字节`)
