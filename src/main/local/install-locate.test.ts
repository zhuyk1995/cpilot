import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cleanRegistryPath,
  pickExecutable,
  pickUninstallEntry,
  resolveFromRegistry
} from './install-locate.ts'
import type { UninstallEntry } from './inspect.ts'

const entry = (over: Partial<UninstallEntry> = {}): UninstallEntry => ({
  name: 'Loop',
  version: '0.1.22',
  location: 'C:\\Users\\me\\AppData\\Local\\Loop',
  icon: 'C:\\Users\\me\\AppData\\Local\\Loop\\echo-hand.exe',
  ...over
})

const existsIn = (paths: string[]) => (path: string) => paths.includes(path)

test('注册表路径去掉引号与图标索引', () => {
  assert.equal(cleanRegistryPath('"C:\\App\\Loop.exe",0'), 'C:\\App\\Loop.exe')
  assert.equal(cleanRegistryPath('C:\\App\\Loop.exe,-1'), 'C:\\App\\Loop.exe')
  assert.equal(cleanRegistryPath('  "C:\\App\\Loop.exe"  '), 'C:\\App\\Loop.exe')
  assert.equal(cleanRegistryPath(''), '')
  assert.equal(cleanRegistryPath(undefined), '')
})

test('按显示名匹配，忽略大小写与 (User) 后缀', () => {
  const entries = [
    entry({ name: 'Loop (User)' }),
    entry({ name: 'Unrelated' })
  ]
  assert.equal(pickUninstallEntry(entries, ['Loop'])?.name, 'Loop (User)')
  assert.equal(pickUninstallEntry(entries, ['loop'])?.name, 'Loop (User)')
  assert.equal(pickUninstallEntry(entries, ['DeepSeek']), undefined)
  assert.equal(pickUninstallEntry(entries, []), undefined)
})

test('主程序优先取 DisplayIcon，其次按候选名在安装目录里找', () => {
  const dir = 'C:\\Users\\me\\AppData\\Local\\Loop'
  const exe = `${dir}\\echo-hand.exe`

  // DisplayIcon 指向真实 exe：直接用
  assert.equal(
    pickExecutable(entry(), ['Loop.exe'], existsIn([exe])),
    exe
  )

  // DisplayIcon 是 .ico：退回安装目录里的候选名
  assert.equal(
    pickExecutable(entry({ icon: `${dir}\\loop.ico` }), ['echo-hand.exe'], existsIn([exe])),
    exe
  )

  // 候选名都不存在：不给答案，让上层继续按路径探测
  assert.equal(pickExecutable(entry({ icon: '' }), ['Loop.exe'], existsIn([exe])), undefined)

  // 没有 InstallLocation：只能靠 DisplayIcon
  assert.equal(pickExecutable(entry({ location: '', icon: '' }), ['Loop.exe'], existsIn([exe])), undefined)
})

test('注册表兜底：名字对得上且主程序存在才算命中，并带出版本号', () => {
  const dir = 'C:\\Users\\me\\AppData\\Local\\Loop'
  const exe = `${dir}\\echo-hand.exe`
  const entries = [
    entry({ name: 'Loop', icon: '' }), // 这条没有可用的主程序
    entry({ name: 'Loop', version: '0.1.22', location: dir, icon: exe }),
    entry({ name: 'DeepSeek', version: '1.0.0', location: 'C:\\DeepSeek', icon: 'C:\\DeepSeek\\DeepSeek.exe' })
  ]

  const hit = resolveFromRegistry(entries, { registryNames: ['Loop'], executableNames: ['echo-hand.exe'] }, existsIn([exe]))
  assert.equal(hit?.binaryPath, exe)
  assert.equal(hit?.version, '0.1.22')
  assert.equal(hit?.matchedName, 'Loop')

  // 名字不在目标里：不碰
  assert.equal(
    resolveFromRegistry(entries, { registryNames: ['ChatGPT'], executableNames: ['echo-hand.exe'] }, existsIn([exe])),
    undefined
  )

  // 没有配置注册表名的目标（如 CLI）直接跳过
  assert.equal(resolveFromRegistry(entries, {}, existsIn([exe])), undefined)
})
