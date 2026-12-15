import assert from 'node:assert/strict'
import test from 'node:test'
import { INVENTORY_SCRIPT, nameFilter } from './inspect.ts'
import { TARGETS } from './targets.ts'

/**
 * 回归保护：这里曾经把 PowerShell 的过滤器写死成 `Loop|DeepSeek|Claude|ChatGPT`，
 * 于是 AIGC Studio 的卸载条目在 PowerShell 里就被丢掉了——注册表里明明有
 * （DisplayName「AIGC Studio 0.4.43」、DisplayIcon 指向 D:\Program Files\AIGC Studio），
 * 却到不了 resolveFromRegistry，界面一直显示「未安装」。
 *
 * 只要 TARGETS 里登记了 registryNames / appxNames，就必须出现在过滤器里，
 * 否则等于白登记。
 */
test('卸载注册表与商店包的过滤器覆盖 TARGETS 里登记的每个名字', () => {
  const filter = nameFilter()
  for (const target of TARGETS) {
    for (const name of [...(target.registryNames ?? []), ...(target.appxNames ?? [])]) {
      assert.ok(
        filter.includes(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        `${target.id} 登记的「${name}」没有出现在过滤器里`
      )
    }
  }
})

test('AIGC Studio 与 CallFans Lite 都在过滤器里（都是自家应用，必须能认出来）', () => {
  const filter = nameFilter()
  assert.ok(filter.includes('AIGC Studio'), 'AIGC Studio 不在过滤器里')
  assert.ok(filter.includes('AIGC 创作台'), 'AIGC 创作台不在过滤器里')
  assert.ok(filter.includes('CallFans Lite'), 'CallFans Lite 不在过滤器里')
})

test('过滤器里的名字按正则转义，不会因为元字符改变匹配语义', () => {
  const filter = nameFilter()
  // 名字里没有未转义的 `.`：`Claude` 之类的字面量不能被当成「任意字符」
  assert.ok(!/[^\\]\./.test(filter), `过滤器里有未转义的点：${filter}`)
  // 能被 PowerShell 当作合法正则使用
  assert.doesNotThrow(() => new RegExp(filter))
})

test('脚本把过滤器当字面量传入，且不把名字拼进 -match 的字面量里', () => {
  const script = INVENTORY_SCRIPT
  assert.ok(script.includes('$pattern'), '脚本应该用变量 $pattern 承载过滤器')
  assert.ok(script.includes("-match $pattern"), '两处 -match 都应该用 $pattern')
  // 写死的名单正是这次要修掉的缺陷形态
  assert.ok(
    !/Where-Object \{ \$\.Name -match "(Loop|DeepSeek|Claude|ChatGPT)/.test(script),
    '脚本里不应再出现写死的应用名单'
  )
})
