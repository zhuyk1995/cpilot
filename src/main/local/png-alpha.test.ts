import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { opaqueRatio } from './png-alpha.ts'

/** 用 SVG 渲染出指定形态的 PNG，避免测试依赖本机安装的应用图标 */
async function render(svg: string, size = 64): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: 300 })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
}

test('实心图标：占比为 1', async () => {
  const png = await render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#D97757"/></svg>`
  )
  const ratio = opaqueRatio(png)
  assert.ok(ratio !== undefined)
  assert.ok(ratio > 0.99, `实心图标应接近 1，实际 ${ratio}`)
})

test('圆角方块：四角透明但占比仍然很高，不能按四角判断', async () => {
  const png = await render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="#D97757"/></svg>`
  )
  const ratio = opaqueRatio(png)
  assert.ok(ratio !== undefined)
  // 圆角只损失一小部分面积，远高于「单色线条」那种 30%
  assert.ok(ratio > 0.85 && ratio < 1, `圆角块应在 0.85 以上，实际 ${ratio}`)
})

test('单色线条：占比很低', async () => {
  const png = await render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
      <path d="M32 10 L52 22 L52 42 L32 54 L12 42 L12 22 Z" fill="none" stroke="#000" stroke-width="3"/>
    </svg>`
  )
  const ratio = opaqueRatio(png)
  assert.ok(ratio !== undefined)
  assert.ok(ratio < 0.6, `线条图标占比应明显偏低，实际 ${ratio}`)
})

test('半透明铺满：按 alpha>200 只统计不透明部分', async () => {
  const png = await render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#000" fill-opacity="0.3"/></svg>`
  )
  const ratio = opaqueRatio(png)
  assert.ok(ratio !== undefined)
  assert.ok(ratio < 0.05, `30% 透明度不应算作不透明，实际 ${ratio}`)
})

test('非 PNG / 损坏数据返回 undefined，不抛异常', () => {
  assert.equal(opaqueRatio(Buffer.from('not a png')), undefined)
  assert.equal(opaqueRatio(Buffer.alloc(0)), undefined)
  // 合法签名但内容截断
  const truncated = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(20)
  ])
  assert.equal(opaqueRatio(truncated), undefined)
})

test('真实图标的量级：带底板的 > 0.9，单色线条 < 0.4', async () => {
  // 与实测的两个包内图标形态一致：一个圆角彩块、一个空心线条
  const plated = await render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="#D97757"/><circle cx="32" cy="32" r="10" fill="#fff"/></svg>`
  )
  const mono = await render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="6" fill="none" stroke="#000" stroke-width="2"/><circle cx="20" cy="20" r="6" fill="none" stroke="#000" stroke-width="2"/><circle cx="44" cy="44" r="6" fill="none" stroke="#000" stroke-width="2"/></svg>`
  )

  const platedRatio = opaqueRatio(plated)
  const monoRatio = opaqueRatio(mono)
  assert.ok(platedRatio !== undefined && platedRatio > 0.9)
  assert.ok(monoRatio !== undefined && monoRatio < 0.4)
  // 80% 这条分界线能把两者分开
  assert.ok(platedRatio > 0.8 && monoRatio < 0.8)
})
