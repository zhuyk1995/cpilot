import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { reuseDownloadedFile, sha256Of } from './reuse.ts'

const CONTENT = 'fake-installer-bytes'
const DIGEST = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

test('文件不存在时不复用，也不报错', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-reuse-'))
  try {
    const result = await reuseDownloadedFile({ path: join(dir, 'a.exe'), sha256: DIGEST })
    assert.equal(result.reused, false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('摘要一致时直接复用，返回真实大小', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-reuse-'))
  try {
    const path = join(dir, 'app.exe')
    await writeFile(path, CONTENT)
    const digest = await sha256Of(path)
    const result = await reuseDownloadedFile({ path, sha256: digest })
    assert.equal(result.reused, true)
    assert.equal(result.size, Buffer.byteLength(CONTENT))
    assert.equal(existsSync(path), true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('摘要不一致就删掉，避免下次 Range 请求撞 416', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-reuse-'))
  try {
    const path = join(dir, 'app.exe')
    await writeFile(path, CONTENT)
    const result = await reuseDownloadedFile({ path, sha256: DIGEST })
    assert.equal(result.reused, false)
    assert.equal(existsSync(path), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('清单没有摘要时不敢复用，删掉重下', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-reuse-'))
  try {
    const path = join(dir, 'app.exe')
    await writeFile(path, CONTENT)
    const result = await reuseDownloadedFile({ path })
    assert.equal(result.reused, false)
    assert.equal(existsSync(path), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
