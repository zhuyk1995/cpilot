import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LocalAppState } from '../../shared/local'
import {
  forgetInstallHint,
  installHintsPath,
  readInstallHints,
  recordInstallHints
} from './install-hints.ts'

function stateOf(patch: Partial<LocalAppState> & Pick<LocalAppState, 'id'>): LocalAppState {
  return {
    label: patch.id,
    installed: false,
    installSource: 'unknown',
    ...patch
  } as LocalAppState
}

test('安装位置提示：记录落点、版本与 mtime，卸载后删条目', async () => {
  const root = await mkdtemp(join(tmpdir(), 'onekit-hints-'))
  const binary = join(root, 'bin', 'claude.exe')
  try {
    await mkdir(join(root, 'bin'), { recursive: true })
    await writeFile(binary, 'fake')
    const binaryMtimeMs = (await stat(binary)).mtimeMs

    recordInstallHints(root, [
      stateOf({
        id: 'claude-code',
        installed: true,
        binaryPath: binary,
        launchId: binary,
        installSource: 'path',
        version: '1.2.3',
        connected: true
      }),
      stateOf({ id: 'loop', installed: false })
    ])

    const hint = readInstallHints(root)['claude-code']
    assert.equal(hint?.binaryPath, binary)
    assert.equal(hint?.installSource, 'path')
    assert.equal(hint?.version, '1.2.3')
    assert.equal(hint?.binaryMtimeMs, binaryMtimeMs)
    assert.equal(readInstallHints(root).loop, undefined, '未安装的目标不该被记录')

    forgetInstallHint(root, 'claude-code')
    assert.equal(readInstallHints(root)['claude-code'], undefined)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('提示文件损坏时按空表处理，不让探测失败', async () => {
  const root = await mkdtemp(join(tmpdir(), 'onekit-hints-bad-'))
  try {
    await writeFile(installHintsPath(root), '{ not json')
    assert.deepEqual(readInstallHints(root), {})
    assert.deepEqual(readInstallHints(undefined), {})
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
