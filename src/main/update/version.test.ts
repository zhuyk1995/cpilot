import assert from 'node:assert/strict'
import test from 'node:test'
import { compareVersions, isNewerVersion, parseVersion } from '../../shared/update.ts'

test('解析发布版与 CI 快照版', () => {
  assert.deepEqual(parseVersion('v0.1.5'), { core: [0, 1, 5], pre: [] })
  assert.deepEqual(parseVersion('0.1.0-dev.202611260937.b75d920'), {
    core: [0, 1, 0],
    pre: ['dev', '202611260937', 'b75d920']
  })
  // 构建元数据不参与比较
  assert.deepEqual(parseVersion('1.2.3+abc'), { core: [1, 2, 3], pre: [] })
  assert.equal(parseVersion(''), null)
  assert.equal(parseVersion('dev'), null)
})

test('core 逐位比较，缺位按 0', () => {
  assert.equal(compareVersions('0.1.5', '0.1.4'), 1)
  assert.equal(compareVersions('0.2.0', '0.1.9'), 1)
  assert.equal(compareVersions('1.0', '1.0.0'), 0)
  assert.equal(compareVersions('v0.1.0', '0.1.0'), 0)
})

test('预发布版小于同 core 的正式版', () => {
  assert.equal(compareVersions('0.1.0', '0.1.0-dev.202611260937.b75d920'), 1)
  assert.equal(compareVersions('0.1.0-rc.1', '0.1.0'), -1)
})

test('快照之间按时间戳与提交号排序', () => {
  const older = '0.1.0-dev.202611250230.aaaaaaa'
  const newer = '0.1.0-dev.202611260937.b75d920'
  assert.equal(isNewerVersion(newer, older), true)
  assert.equal(isNewerVersion(older, newer), false)
  assert.equal(compareVersions(newer, newer), 0)
})

test('dev 快照能升到正式版，反过来不会降级', () => {
  assert.equal(isNewerVersion('0.1.1', '0.1.0-dev.202611260937.b75d920'), true)
  assert.equal(isNewerVersion('0.1.0', '0.1.0-dev.202611260937.b75d920'), true)
  assert.equal(isNewerVersion('0.0.9', '0.1.0-dev.202611260937.b75d920'), false)
})

test('无法解析的版本不误报升级', () => {
  assert.equal(isNewerVersion('dev', '0.1.0'), false)
  assert.equal(isNewerVersion('0.1.0', 'dev'), false)
})
