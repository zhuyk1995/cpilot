import assert from 'node:assert/strict'
import test from 'node:test'
import { findTarget } from './targets.ts'

/**
 * 回归保护：Loop 0.1.22 起主程序叫 echo-hand.exe（ProductName 仍是 Loop），
 * 早期只写了 Loop.exe，导致装好的机器被判成「未安装」。
 */
test('Loop 的主程序候选包含 echo-hand.exe，并配置了注册表兜底', () => {
  const loop = findTarget('loop')
  assert.ok(loop)
  assert.ok(
    loop.executables.some((path) => /echo-hand\.exe$/i.test(path)),
    '候选路径里必须包含 echo-hand.exe'
  )
  assert.ok(loop.executableNames?.includes('echo-hand.exe'))
  assert.deepEqual(loop.registryNames, ['Loop'])
  // 界面进程是 echo-hand；loop-agent 是常驻代理，不能当成「界面在运行」
  assert.ok(loop.processNames?.includes('echo-hand'))
  assert.ok(!loop.processNames?.includes('loop-agent'))
})

test('DeepSeek 也配了注册表兜底（自定义目录安装时靠它）', () => {
  const deepseek = findTarget('deepseek')
  assert.ok(deepseek)
  assert.ok((deepseek.registryNames?.length ?? 0) > 0)
  assert.ok((deepseek.executableNames?.length ?? 0) > 0)
})
