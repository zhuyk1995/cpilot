import assert from 'node:assert/strict'
import test from 'node:test'
import { createModelCatalogClient, displayModelName, normalizeCatalog } from './models.ts'

const RAW = {
  updatedAt: '2026-11-25T09:58:00Z',
  currency: 'USD',
  creditsPerUsd: 7.2,
  models: [
    {
      id: 'gpt-image-2.5-flare',
      object: 'model',
      owned_by: 'jtree',
      family: 'gpt-image-2.5',
      protocol: 'openai',
      mode: 'image_generation',
      discount_ratio: null
    },
    {
      id: 'claude-opus-5-5',
      family: 'Claude Opus 5.5',
      owned_by: 'anthropic',
      protocol: 'anthropic',
      mode: 'chat',
      discount_ratio: 0.9
    }
  ]
}

test('normalizeCatalog 收敛字段并保留折扣', () => {
  const catalog = normalizeCatalog(RAW)

  assert.equal(catalog.currency, 'USD')
  assert.equal(catalog.creditsPerUsd, 7.2)
  assert.equal(catalog.models.length, 2)
  assert.deepEqual(catalog.models[0], {
    id: 'gpt-image-2.5-flare',
    family: 'gpt-image-2.5',
    ownedBy: 'jtree',
    protocol: 'openai',
    mode: 'image_generation',
    discountRatio: null
  })
  assert.equal(catalog.models[1].discountRatio, 0.9)
})

test('缺字段时给安全默认值，不抛错', () => {
  const catalog = normalizeCatalog({ models: [{ id: 'm1' }, { family: 'no-id' }, null] })

  assert.equal(catalog.models.length, 1)
  assert.equal(catalog.models[0].family, 'm1')
  assert.equal(catalog.models[0].mode, 'chat')
  assert.equal(catalog.creditsPerUsd, 7.2)
  assert.equal(catalog.updatedAt, '')
})

test('displayModelName 优先 family，未知模型回落原始 id', () => {
  const catalog = normalizeCatalog(RAW)

  assert.equal(displayModelName('gpt-image-2.5-flare', catalog), 'gpt-image-2.5')
  assert.equal(displayModelName('not-in-catalog', catalog), 'not-in-catalog')
  assert.equal(displayModelName('gpt-image-2.5-flare', null), 'gpt-image-2.5-flare')
})

test('目录结果在 TTL 内命中缓存，不重复请求', async () => {
  let calls = 0
  const client = createModelCatalogClient({
    baseUrl: 'https://account.example.test',
    fetchImpl: async () => {
      calls += 1
      return new Response(JSON.stringify(RAW), { status: 200 })
    }
  })

  const first = await client.fetchCatalog()
  const second = await client.fetchCatalog()

  assert.equal(calls, 1)
  assert.equal(first.models.length, second.models.length)
})
