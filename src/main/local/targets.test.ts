import assert from 'node:assert/strict'
import test from 'node:test'
import { claudeDataDirsFor, findTarget, macExecutables, processNamesFor } from './targets.ts'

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

/**
 * macOS 分支本机跑不到，用纯函数直接断言「按平台取到的是哪一组进程名」。
 * 这里的错会让 mac 上要么永远显示「未运行」，要么把别的进程误判成目标应用。
 */
test('按平台取进程名：mac 用 macProcessNames，没写就回落 Windows 那组', () => {
  const claude = findTarget('claude')
  assert.ok(claude)
  assert.deepEqual(processNamesFor(claude, 'darwin'), ['Claude'])
  assert.deepEqual(processNamesFor(claude, 'win32'), ['claude'])

  // CLI 目标在两端都不判断运行状态
  const cli = findTarget('claude-code')
  assert.ok(cli)
  assert.deepEqual(processNamesFor(cli, 'darwin'), [])
  assert.deepEqual(processNamesFor(cli, 'win32'), [])

  // Loop 两边都是 echo-hand 起家，mac 额外兜一个小写 loop
  const loop = findTarget('loop')
  assert.ok(loop)
  assert.ok(processNamesFor(loop, 'darwin').includes('echo-hand'))
  assert.ok(processNamesFor(loop, 'win32').includes('echo-hand'))
})

test('mac 安装路径覆盖 /Applications 与用户级 ~/Applications', () => {
  for (const id of ['claude', 'chatgpt', 'deepseek', 'loop', 'aigc-studio', 'callfans-lite'] as const) {
    const paths = macExecutables(id)
    assert.ok(paths.length >= 2, `${id} 应同时覆盖系统级与用户级 Applications`)
    assert.ok(
      paths.some((path) => path.startsWith('/Applications/')),
      `${id} 要有系统级 /Applications 候选`
    )
    assert.ok(
      paths.some((path) => /[\\/]Users[\\/]|Applications[\\/]/.test(path) && !path.startsWith('/Applications/')),
      `${id} 要有用户级候选（沙箱/无管理员权限时落点）`
    )
    assert.ok(
      paths.every((path) => path.endsWith('.app')),
      `${id} 的 mac 候选应以 .app 结尾`
    )
  }
})

/**
 * Claude 桌面端的配置落点。真机写一次才算数，但「少一层 Application Support」
 * 「mac 用了 Windows 的反斜杠路径」这类错误在 Windows 上就能断言。
 */
test('Claude 桌面端数据目录：mac 只有 ~/Library/Application Support/Claude', () => {
  const dirs = claudeDataDirsFor('darwin', {
    home: '/Users/me',
    localAppData: '/Users/me/AppData/Local',
    appData: '/Users/me/AppData/Roaming'
  }).map((dir) => dir.replace(/\\/g, '/'))
  // 段序是关键：join 用宿主机分隔符，Windows 上跑这条会得到反斜杠，先归一化再比
  assert.deepEqual(dirs, ['/Users/me/Library/Application Support/Claude'])
  // mac 上没有 Claude-3p 变体；出现就说明平台判断漏了
  assert.equal(dirs.some((dir) => dir.includes('Claude-3p')), false)
})

test('Claude 桌面端数据目录：Windows 三个候选，3p 优先', () => {
  const dirs = claudeDataDirsFor('win32', {
    home: 'C:\\Users\\me',
    localAppData: 'C:\\Users\\me\\AppData\\Local',
    appData: 'C:\\Users\\me\\AppData\\Roaming'
  })
  assert.deepEqual(dirs, [
    'C:\\Users\\me\\AppData\\Local\\Claude-3p',
    'C:\\Users\\me\\AppData\\Local\\Claude',
    'C:\\Users\\me\\AppData\\Roaming\\Claude'
  ])
})

/**
 * ChatGPT 的配置落点是 `~/.codex/config.toml`，两端同一个相对位置。
 * 这条锁住「别在 mac 上换成 Application Support」——那边官方没这个目录。
 */
test('ChatGPT 的配置落点两端都是 ~/.codex/config.toml', () => {
  const chatgpt = findTarget('chatgpt')
  assert.ok(chatgpt)
  assert.ok(
    chatgpt.configFiles.every((path) => path.replace(/\\/g, '/').includes('/.codex/')),
    '必须在 ~/.codex 下，不能改到 Application Support'
  )
  assert.ok(chatgpt.configFiles.every((path) => path.replace(/\\/g, '/').endsWith('/config.toml')))
})
