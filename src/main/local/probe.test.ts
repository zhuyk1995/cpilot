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

test('401 归类为 auth_failed，且不返回模型', async () => {
  const restore = stubFetch(() => new Response('nope', { status: 401 }))

  try {
    const result = await fetchModels({ baseUrl: 'https://gw.example', token: 'bad' })
    assert.equal(result.ok, false)
    assert.equal(result.code, 'auth_failed')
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
    assert.equal(result.code, 'invalid_url')
    assert.match(result.message ?? '', /网关地址/)
  } finally {
    restore()
  }
})

/**
 * 401 的文案在 0.1.2 之前是「密钥已失效，请重新登录后再试」，
 * 但重新登录拿到的往往还是同一把密钥——真正的原因多半是地址与密钥不是同一套。
 * 这里锁住：文案要把地址纳入排查方向，并且结果里带上实际请求地址。
 */
test('401：文案指向地址与密钥是否同一套，并带出实际请求地址', async () => {
  const restore = stubFetch(() => new Response('{"code":"API_KEY_REQUIRED"}', { status: 401 }))

  try {
    const result = await probeGateway({ baseUrl: 'https://claude-gpt.cc', token: 'sk-test' })
    assert.equal(result.code, 'auth_failed')
    assert.match(result.message ?? '', /地址/, '文案要把「地址」纳入排查方向')
    assert.equal(result.target, 'claude-gpt.cc/v1/models')
  } finally {
    restore()
  }
})

test('请求地址：末尾斜杠去掉，baseUrl 自带 /v1 时暴露重复路径', async () => {
  const restore = stubFetch(() => new Response('{"data":[]}', { status: 200 }))

  try {
    const trailing = await probeGateway({ baseUrl: 'https://api.example.com/', token: 'sk' })
    assert.equal(trailing.target, 'api.example.com/v1/models')

    // 用户把 /v1 也填进来时，拼出来的就是 /v1/v1/models —— 这个信息要能一眼看到
    const duplicated = await probeGateway({ baseUrl: 'https://api.example.com/v1', token: 'sk' })
    assert.equal(duplicated.target, 'api.example.com/v1/v1/models')
  } finally {
    restore()
  }
})
