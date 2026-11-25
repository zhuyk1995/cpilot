import assert from 'node:assert/strict'
import test from 'node:test'
import type { execFile } from 'node:child_process'
import { buildVersionCommand, parseVersionString, readDesktopVersion } from './exe-version.ts'

test('从带后缀的输出里抽出纯版本号', () => {
  assert.equal(parseVersionString('1.4.2+abc'), '1.4.2')
  assert.equal(parseVersionString('26.1007.2314\n'), '26.1007.2314')
  assert.equal(parseVersionString('2.1.328 (build 9)'), '2.1.328')
  assert.equal(parseVersionString('no version here'), undefined)
  assert.equal(parseVersionString(''), undefined)
})

test('Windows 走 PowerShell 读 ProductVersion，路径单引号被转义', () => {
  const { command, args } = buildVersionCommand("C:\\Program Files\\It's\\Claude.exe", 'win32')
  assert.equal(command, 'powershell.exe')
  const script = args[args.length - 1]
  assert.ok(script.includes('VersionInfo.ProductVersion'))
  assert.ok(script.includes("It''s"))
})

test('macOS 走 defaults 读 Info.plist', () => {
  const { command, args } = buildVersionCommand('/Applications/Claude.app', 'darwin')
  assert.equal(command, 'defaults')
  assert.deepEqual(args, [
    'read',
    '/Applications/Claude.app/Contents/Info.plist',
    'CFBundleShortVersionString'
  ])
})

test('命令失败时返回 undefined，不抛错', async () => {
  const failing = ((..._args: unknown[]) => {
    const callback = _args[_args.length - 1] as (error: Error, stdout: string) => void
    callback(new Error('not found'), '')
  }) as unknown as typeof execFile

  assert.equal(await readDesktopVersion('C:\\nope.exe', 'win32', failing), undefined)
})
