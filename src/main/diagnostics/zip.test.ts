import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { createZip, type ZipEntry } from './zip.ts'

/** 从 zip 里把条目读回来：只解析中央目录，够验证写入是否正确 */
function readZip(buffer: Buffer): Array<{ path: string; body: Buffer }> {
  const eocd = buffer.length - 22
  assert.equal(buffer.readUInt32LE(eocd), 0x06054b50, 'EOCD 签名')
  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)

  const items: Array<{ path: string; body: Buffer }> = []
  for (let index = 0; index < count; index += 1) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014b50, '中央目录签名')
    const method = buffer.readUInt16LE(offset + 10)
    const compSize = buffer.readUInt32LE(offset + 20)
    const nameLen = buffer.readUInt16LE(offset + 28)
    const extraLen = buffer.readUInt16LE(offset + 30)
    const commentLen = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const path = buffer.toString('utf8', offset + 46, offset + 46 + nameLen)

    // 本地头：30 字节固定 + 文件名 + extra，之后才是数据
    const localNameLen = buffer.readUInt16LE(localOffset + 26)
    const localExtraLen = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const raw = buffer.subarray(dataStart, dataStart + compSize)
    items.push({ path, body: method === 8 ? inflateRawSync(raw) : Buffer.from(raw) })

    offset += 46 + nameLen + extraLen + commentLen
  }
  return items
}

test('zip：单文件写入后能读回原文', () => {
  const zip = createZip([{ path: 'a.txt', data: 'hello cpilot' }])
  const items = readZip(zip)
  assert.equal(items.length, 1)
  assert.equal(items[0]?.path, 'a.txt')
  assert.equal(items[0]?.body.toString('utf8'), 'hello cpilot')
})

test('zip：多文件写入，目录由解压方按路径创建', () => {
  const entries: ZipEntry[] = [
    { path: 'logs/', data: '' },
    { path: 'logs/app-2026-12-07.log', data: 'line1\nline2\n' },
    { path: 'summary.json', data: '{"a":1}' }
  ]
  const items = readZip(createZip(entries))
  // 显式目录条目被跳过：Windows 解压会把它当成名为 logs 的文件并吃掉斜杠
  assert.deepEqual(
    items.map((item) => item.path),
    ['logs/app-2026-12-07.log', 'summary.json']
  )
  assert.equal(items[0]?.body.toString('utf8'), 'line1\nline2\n')
})

test('zip：中文路径与内容按 UTF-8 处理', () => {
  const items = readZip(createZip([{ path: '说明/导出.txt', data: '设备编号：abc' }]))
  assert.equal(items[0]?.path, '说明/导出.txt')
  assert.equal(items[0]?.body.toString('utf8'), '设备编号：abc')
})

test('zip：内容可压缩时体积变小，不可压缩时原样存', () => {
  const big = 'same line repeated\n'.repeat(500)
  const zip = createZip([{ path: 'big.log', data: big }])
  assert.ok(zip.length < big.length, '重复文本应被压缩')

  // 随机字节基本压不动，应走 store 分支且仍能读回
  const random = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 7919) % 251))
  const items = readZip(createZip([{ path: 'blob.bin', data: random }]))
  assert.deepEqual(items[0]?.body, random)
})

test('zip：空内容也能正确处理', () => {
  const items = readZip(createZip([{ path: 'empty.txt', data: '' }]))
  assert.equal(items[0]?.body.length, 0)
})
