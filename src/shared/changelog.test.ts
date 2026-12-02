import assert from 'node:assert/strict'
import test from 'node:test'
import {
  baseVersion,
  findEntryForVersion,
  parseChangelog,
  shouldAnnounceWhatsNew,
  type ChangelogEntry
} from './changelog.ts'

const SAMPLE = `# CPilot 更新日志

<!-- 出包脚本读第一条作为 latest.json 的 notes -->

## 0.1.0 · 2026-12-02 · 外观主题
- 新增「外观」设置：跟随系统 / 浅色 / 深色
- 深色下品牌橙与状态色保持原有语义

## 0.1.0 · 2026-12-01 · Loop 修复

- 修复 Loop 安装包重复下载失败
- 还是第二行
`

test('按 ## 切分条目，保留多行说明与顺序', () => {
  const entries = parseChangelog(SAMPLE)

  assert.equal(entries.length, 2)
  assert.deepEqual(entries[0], {
    version: '0.1.0',
    date: '2026-12-02',
    title: '外观主题',
    notes: '- 新增「外观」设置：跟随系统 / 浅色 / 深色\n- 深色下品牌橙与状态色保持原有语义'
  })
  assert.equal(entries[1].title, 'Loop 修复')
  // 条目内外的空行被裁掉，行间换行保留
  assert.equal(entries[1].notes, '- 修复 Loop 安装包重复下载失败\n- 还是第二行')
})

test('标题可省略，日期可省略，v 前缀会去掉', () => {
  const entries = parseChangelog(
    ['## v0.2.0 · 2026-12-05', '- 只有版本和日期', '', '## 0.3.0', '- 都没有'].join('\n')
  )

  assert.deepEqual(entries[0], { version: '0.2.0', date: '2026-12-05', title: '', notes: '- 只有版本和日期' })
  assert.deepEqual(entries[1], { version: '0.3.0', date: '', title: '', notes: '- 都没有' })
})

test('HTML 注释与大标题不进入说明', () => {
  const entries = parseChangelog('<!-- 说明 -->\n# 标题\n\n## 0.1.0 · 2026-12-02\n- 内容\n<!-- 内部备注 -->')
  assert.equal(entries[0].notes, '- 内容')
})

test('空文件与没有条目的文件返回空数组', () => {
  assert.deepEqual(parseChangelog(''), [])
  assert.deepEqual(parseChangelog('# 只有标题\n\n一段说明\n'), [])
})

test('版本匹配：精确优先，其次按主线版本', () => {
  const entries: ChangelogEntry[] = [
    { version: '0.1.0-dev.202612020900.abc1234', date: '2026-12-02', title: '构建', notes: '精确' },
    { version: '0.1.0', date: '2026-12-01', title: '主线', notes: '主线' },
    { version: '0.0.9', date: '2026-11-20', title: '旧', notes: '旧' }
  ]

  assert.equal(findEntryForVersion(entries, '0.1.0-dev.202612020900.abc1234')?.notes, '精确')
  assert.equal(findEntryForVersion(entries, 'v0.1.0')?.notes, '主线')
  // 0.1.0-dev.xxx 找不到精确条目时退到主线版本，而不是误配到 0.0.9
  assert.equal(findEntryForVersion(entries, '0.1.0-dev.202612031200.def5678')?.notes, '主线')
  assert.equal(findEntryForVersion(entries, '9.9.9'), undefined)
  assert.equal(findEntryForVersion(entries, ''), undefined)
})

test('主线版本号提取', () => {
  assert.equal(baseVersion('0.1.0-dev.202612020900.abc1234'), '0.1.0')
  assert.equal(baseVersion('v1.2.3'), '1.2.3')
  assert.equal(baseVersion('1.2.3+sha'), '1.2.3')
})

test('是否弹「本次更新内容」', () => {
  // 全新安装：静默
  assert.equal(shouldAnnounceWhatsNew({ current: '1.0.0', hasPriorInstall: false }), false)
  // 老版本升级上来（首次带此功能）：弹一次
  assert.equal(shouldAnnounceWhatsNew({ current: '1.0.0', hasPriorInstall: true }), true)
  // 版本没变：不弹
  assert.equal(
    shouldAnnounceWhatsNew({ previous: '1.0.0', current: '1.0.0', hasPriorInstall: true }),
    false
  )
  // 正常升级：弹
  assert.equal(
    shouldAnnounceWhatsNew({ previous: '0.9.0', current: '1.0.0', hasPriorInstall: true }),
    true
  )
  assert.equal(shouldAnnounceWhatsNew({ previous: '0.9.0', current: '', hasPriorInstall: true }), false)
})
