#!/usr/bin/env node
/**
 * 真实账号验证：确认 rotate 接口的响应形态。
 *
 * 为什么单独写脚本而不是让界面点一遍：
 *   验证的目的是确认「rotate 到底返回明文还是只返回 hint」，这决定代码里
 *   补 reveal 那条分支是否会被走到。用界面点只能看到最终结果，看不到响应原文。
 *
 * 危险提示：**这会真的轮换密钥，旧 Key 立即失效。**
 *   默认只做 dry-run（只查元数据与 reveal 字段，不轮换）；
 *   加 --yes 才会真的调 rotate。
 *
 * 用法：
 *   node scripts/verify-rotate.mjs                  # 只读探测，安全
 *   node scripts/verify-rotate.mjs --yes            # 真的轮换（旧 Key 立即失效）
 *   node scripts/verify-rotate.mjs --yes --base-url https://api.callfansai.com
 *
 * 令牌从哪来：
 *   本脚本需要 access token。auth.bin 用系统密钥库加密，脚本解不开，
 *   所以由使用者从开发者工具（Network 里任一请求的 Authorization）取一次，
 *   通过环境变量传入，不落盘、不进历史：
 *     CPILOT_TOKEN='eyJ...' node scripts/verify-rotate.mjs
 */

import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    yes: { type: 'boolean', default: false },
    'base-url': { type: 'string', default: process.env.CPILOT_GATEWAY_URL || 'https://api.callfansai.com' }
  }
})

const token = process.env.CPILOT_TOKEN?.trim()
if (!token) {
  console.error('缺少 CPILOT_TOKEN。请从已登录客户端的请求头里取一次 access token，用环境变量传入。')
  process.exit(2)
}

const baseUrl = values['base-url'].replace(/\/+$/, '')

async function call(method, path) {
  const startedAt = Date.now()
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    ...(method === 'POST' ? { body: '{}' } : {})
  })
  const text = await response.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    body = text
  }
  return { status: response.status, ms: Date.now() - startedAt, body }
}

/** 只打印结构，不打印任何可能是密钥的值 */
function describe(body) {
  const unwrapped = body && typeof body === 'object' && body.data && typeof body.data === 'object' ? body.data : body
  if (!unwrapped || typeof unwrapped !== 'object') return { type: typeof unwrapped }
  const fields = {}
  for (const [key, value] of Object.entries(unwrapped)) {
    if (typeof value === 'string') {
      // 长字符串很可能是密钥：只报长度与首尾，绝不整段打印
      fields[key] =
        value.length > 12 ? `<string len=${value.length} head=${value.slice(0, 4)}… tail=${value.slice(-4)}>` : value
    } else {
      fields[key] = value
    }
  }
  return fields
}

console.log(`目标：${baseUrl}`)
console.log(`模式：${values.yes ? '真实轮换（旧 Key 会立即失效）' : '只读探测（不轮换）'}`)
console.log('')

// ── 1. 元数据
const meta = await call('GET', '/api/v1/consumer/api-key')
console.log(`[1] GET  api-key        ${meta.status} ${meta.ms}ms`)
console.log('    ', JSON.stringify(describe(meta.body)))
if (meta.status === 401) {
  console.error('令牌无效或已过期，请重新取一次。')
  process.exit(1)
}

// ── 2. reveal（只读，不改变服务端状态；但会暴露明文，故只报结构）
const reveal = await call('POST', '/api/v1/consumer/api-key/reveal')
console.log(`[2] POST api-key/reveal ${reveal.status} ${reveal.ms}ms`)
console.log('    ', JSON.stringify(describe(reveal.body)))

if (!values.yes) {
  console.log('')
  console.log('只读探测完成。要验证 rotate 的响应形态，加 --yes 重新运行（旧 Key 会立即失效）。')
  console.log('结论关注点：rotate 返回体里有没有形如 key/apiKey/api_key/secret 的明文字段。')
  process.exit(0)
}

// ── 3. rotate（破坏性）
console.log('')
console.log('正在轮换…')
const rotate = await call('POST', '/api/v1/consumer/api-key/rotate')
console.log(`[3] POST api-key/rotate ${rotate.status} ${rotate.ms}ms`)
console.log('    ', JSON.stringify(describe(rotate.body)))

// ── 4. 轮换后再 reveal 一次：确认能否取回新明文（这是代码里的兜底路径）
const after = await call('POST', '/api/v1/consumer/api-key/reveal')
console.log(`[4] POST reveal（轮换后） ${after.status} ${after.ms}ms`)
console.log('    ', JSON.stringify(describe(after.body)))

console.log('')
console.log('判定：')
const unwrappedRotate =
  rotate.body && typeof rotate.body === 'object' && rotate.body.data && typeof rotate.body.data === 'object'
    ? rotate.body.data
    : rotate.body
const hasPlaintext = ['key', 'apiKey', 'api_key', 'secret'].some(
  (field) => typeof unwrappedRotate?.[field] === 'string' && unwrappedRotate[field].length > 12
)
console.log(
  hasPlaintext
    ? '  rotate 直接返回明文 → 代码走 source=rotate 分支'
    : '  rotate 只返回 hint/元数据 → 代码走「补一次 reveal」分支（source=reveal）'
)
console.log('  轮换后 reveal 能否取到新明文：', after.status === 200 ? '见 [4] 的字段结构' : `HTTP ${after.status}`)
