import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { peekWindowsInventory, resetInventoryCache, setInventoryCacheDir } from './inspect.ts'

/** 清单一律按 5 分钟 TTL 判断新鲜度 */
const writeCache = (dir: string, at: number) =>
  writeFileSync(
    join(dir, 'local-inventory.json'),
    JSON.stringify({
      at,
      packages: [{ name: 'Claude', version: '4.1.0', installLocation: 'C:/Apps/Claude', familyName: 'f' }],
      startApps: [{ name: 'Loop', appId: 'com.loop.desktop' }],
      uninstalls: [{ name: 'Loop', version: '0.1.22', location: 'C:/Loop', icon: 'C:/Loop/echo-hand.exe' }]
    })
  )

test('冷启动读磁盘快照：新鲜时不标记 stale', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cpilot-inv-'))
  try {
    writeCache(dir, Date.now())
    setInventoryCacheDir(dir)
    resetInventoryCache()

    const { inventory, stale } = peekWindowsInventory()
    assert.equal(inventory.packages.length, 1)
    assert.equal(inventory.uninstalls[0]?.name, 'Loop')
    assert.equal(stale, false)
  } finally {
    setInventoryCacheDir(undefined)
    resetInventoryCache()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('超过 5 分钟的快照仍然可用，但要标记 stale 让上层补刷', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cpilot-inv-'))
  try {
    writeCache(dir, Date.now() - 6 * 60_000)
    setInventoryCacheDir(dir)
    resetInventoryCache()

    const { inventory, stale } = peekWindowsInventory()
    assert.equal(inventory.packages.length, 1, '过期数据照样返回，不能空手')
    assert.equal(stale, true)
  } finally {
    setInventoryCacheDir(undefined)
    resetInventoryCache()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('没有缓存文件时返回空清单并标记 stale', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cpilot-inv-'))
  try {
    setInventoryCacheDir(dir)
    resetInventoryCache()
    const { inventory, stale } = peekWindowsInventory()
    assert.deepEqual(inventory.packages, [])
    assert.equal(stale, true)
  } finally {
    setInventoryCacheDir(undefined)
    resetInventoryCache()
    rmSync(dir, { recursive: true, force: true })
  }
})
