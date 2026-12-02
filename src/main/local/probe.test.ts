import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchModels, probeGateway } from './probe.ts'

/** 用假 fetch 验证解析与错误分类，不打真实网络 */
function stubFetch(handler: () => Response | Promise<Response>): () => void {
  const original = globalThis.fetch
  globalThis.fetch = (async () => handler()) as typeof globalThis.fetch
  return () => {
    globalThis.fetch = original
  }
}

test('模型目录去重并按 id 排序', async () => {
  const restore = stubFetch(
    () =>
      new Response(
        JSON.stringify({
          data: [{ id: 'gpt-6' }, { id: 'claude-opus-5' }, { id: 'gpt-6' }, { id: ' ' }]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
  )

  try {
    const result = await fetchModels({ baseUrl: 'https://gw.example', token: 'sk-test' })
    assert.equal(result.ok, true)
    assert.deepEqual(
      result.models.map((item) => item.id),
      ['claude-opus-5', 'gpt-6']
    )
  } finally {
    restore()
  }
})

test('兼容 { models: [...] } 与 owned_by 字段', async () => {
  const restore = stubFetch(
    () =>
      new Response(JSON.stringify({ models: [{ id: 'deepseek-chat', owned_by: 'deepseek' }] }), {
        status: 200
      })
  )

  try {
    const result = await fetchModels({ baseUrl: 'https://gw.example', token: 'sk-test' })
    assert.equal(result.models.length, 1)
    assert.equal(result.models[0].id, 'deepseek-chat')
    assert.equal(result.models[0].ownedBy, 'deepseek')
  } finally {
    restore()
  }
})

test('401 归类为 unauthorized，且不返回模型', async () => {
  const restore = stubFetch(() => new Response('nope', { status: 401 }))

  try {
    const result = await fetchModels({ baseUrl: 'https://gw.example', token: 'bad' })
    assert.equal(result.ok, false)
    assert.equal(result.code, 'unauthorized')
    assert.deepEqual(result.models, [])
  } finally {
    restore()
  }
})

test('地址为空时不发请求，直接给出提示', async () => {
  const restore = stubFetch(() => {
    throw new Error('不应该发出请求')
  })

  try {
    const result = await probeGateway({ baseUrl: '   ', token: 'sk' })
    assert.equal(result.ok, false)
    assert.equal(result.code, 'network')
    assert.match(result.message ?? '', /网关地址/)
  } finally {
    restore()
  }
})
