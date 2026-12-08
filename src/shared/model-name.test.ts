import assert from 'node:assert/strict'
import test from 'node:test'
import { modelDisplayName, modelKindLabel } from './model-name.ts'
import { MODEL_DISPLAY_SNAPSHOT } from './model-name.snapshot.ts'

test('品牌代号转可读名，版本号合并', () => {
  assert.equal(modelDisplayName('claude-opus-5-5-c-max'), 'Claude Opus 5.5 C-Max')
  assert.equal(modelDisplayName('claude-haiku-5-5'), 'Claude Haiku 5.5')
  assert.equal(modelDisplayName('claude-fable-5-1'), 'Claude Fable 5.1')
})

test('图像模型先匹配 GPT Image，不会被 GPT 吃掉', () => {
  assert.equal(modelDisplayName('gpt-image-2.5-flare'), 'GPT Image 2.5 Flare')
  assert.equal(modelDisplayName('gpt-6-1-sol'), 'GPT 6.1 Sol')
})

test('品牌自带数字时保留版本', () => {
  assert.equal(modelDisplayName('qwen3.8-max'), 'Qwen 3.8 Max')
  assert.equal(modelDisplayName('qwen3-vl-plus'), 'Qwen 3 VL Plus')
  assert.equal(modelDisplayName('wan3.0-video-prime'), 'Wan 3.0 Video Prime')
})

test('缩写整体大写', () => {
  assert.equal(modelDisplayName('qwen-audio-3.0-asr-filetrans'), 'Qwen Audio 3.0 ASR Filetrans')
  assert.equal(modelDisplayName('gemini-3.1-flash-lite-c-gcp'), 'Gemini 3.1 Flash Lite C-GCP')
})

test('未知品牌原样返回，绝不改写 id', () => {
  assert.equal(modelDisplayName('some-internal-model'), 'some-internal-model')
  assert.equal(modelDisplayName(''), '')
  assert.equal(modelDisplayName('  glm-5.3  '), 'GLM 5.3')
})

test('模型类型说明是人话', () => {
  assert.equal(modelKindLabel('image_generation'), '图像')
  assert.equal(modelKindLabel(undefined), '对话')
})

test('展示名快照：平台全部 76 个 id 的可读名固化，规则一变 diff 立刻可见', () => {
  assert.ok(MODEL_DISPLAY_SNAPSHOT.length >= 70, '快照条数异常，可能生成脚本没跑全')

  const changed: string[] = []
  for (const [id, expected] of MODEL_DISPLAY_SNAPSHOT) {
    const actual = modelDisplayName(id)
    if (actual !== expected) changed.push(`${id}: ${expected} -> ${actual}`)
  }

  assert.deepEqual(
    changed,
    [],
    `规则改动影响了 ${changed.length} 个模型名，逐条确认是否有意：\n${changed.join('\n')}`
  )
})
