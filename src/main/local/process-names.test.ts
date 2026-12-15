import assert from 'node:assert/strict'
import test from 'node:test'
import {
  matchRunning,
  parseProcessSnapshot,
  parsePsComm,
  parsePsElapsed,
  parseTasklistCsv,
  targetStartTime
} from './process-names.ts'

test('解析 tasklist CSV：小写、去掉 .exe、跳过表头', () => {
  const output = [
    '"Image Name","PID","Session Name","Session#","Mem Usage"',
    '"System Idle Process","0","Services","0","8 K"',
    '"Claude.exe","4242","Console","1","120,000 K"',
    '"DSH Desktop","1234","Console","1","88,000 K"',
    ''
  ].join('\r\n')

  const names = parseTasklistCsv(output)
  assert.ok(names.has('claude'))
  assert.ok(names.has('dsh desktop'), '带空格的进程名要保留')
  assert.ok(names.has('system idle process'))
  assert.ok(!names.has('image name'), '表头不是进程')
  assert.ok(!names.has('claude.exe'), '统一去掉扩展名')
})

test('中文表头与空输出不报错', () => {
  assert.deepEqual([...parseTasklistCsv('"映像名称","PID","会话名","会话#","内存使用"')], [])
  assert.deepEqual([...parseTasklistCsv('')], [])
  assert.deepEqual([...parseTasklistCsv('\n\n')], [])
})

test('进程名匹配大小写不敏感，任一命中即为运行中', () => {
  const running = new Set(['claude', 'echo-hand'])
  assert.equal(matchRunning(['Claude'], running), true)
  assert.equal(matchRunning(['CLAUDE'], running), true)
  assert.equal(matchRunning(['ChatGPT', 'echo-hand'], running), true)
  assert.equal(matchRunning(['ChatGPT'], running), false)
  assert.equal(matchRunning([], running), false)
})

test('不做前缀/子串匹配：claude 不能命中 claude-code', () => {
  const running = new Set(['claude-code'])
  assert.equal(matchRunning(['claude'], running), false)
})

test('macOS：从 ps comm 输出里取进程名，去掉路径与后缀噪声', () => {
  const output = [
    '/sbin/launchd',
    '/Applications/Claude.app/Contents/MacOS/Claude',
    '/Applications/ChatGPT.app/Contents/MacOS/ChatGPT',
    '/Applications/AIGC Studio.app/Contents/MacOS/AIGC Studio',
    '/Applications/AIGC Studio.app/Contents/Frameworks/AIGC Studio Helper (Renderer)',
    '/usr/libexec/sshd-keygen-wrapper',
    '  '
  ].join('\n')

  const names = parsePsComm(output)
  assert.ok(names.has('claude'), '路径取最后一段并小写')
  assert.ok(names.has('chatgpt'))
  assert.ok(names.has('aigc studio'), '带空格的进程名要保留')
  assert.ok(names.has('launchd'))
  assert.equal(names.has(''), false, '空行不能产生空名字')

  // mac 上同样走精确匹配，Claude Code 的 claude 不会命中 Claude 桌面版的 app 进程名以外的东西
  assert.equal(matchRunning(['Claude'], names), true)
  assert.equal(matchRunning(['echo-hand'], names), false)
})

test('macOS：comm 带 (deleted) 之类的后缀也能认出来', () => {
  const names = parsePsComm('/usr/local/bin/claude (deleted)\n')
  assert.ok(names.has('claude'))
})

test('启动时间表：同名多进程取最早那个，helper 不算运行起点', () => {
  const output = [
    'ChatGPT|1797313321619',
    'chatgpt|1797313329591',
    'ChatGPT|1797313320362',
    'echo-hand|1797314195911',
    ''
  ].join('\r\n')

  const { starts } = parseProcessSnapshot(output)
  assert.equal(starts.get('chatgpt'), 1797313320362, '同名进程取最早，且大小写归一')
  assert.equal(starts.get('echo-hand'), 1797314195911)
  assert.equal(starts.get('claude'), undefined)
})

test('启动时间表：坏行丢弃；时间戳读不到但名字有效仍算在跑', () => {
  const { names, starts } = parseProcessSnapshot(
    ['', 'no-separator', 'Claude|', '|123', 'Claude|abc', 'Claude|0', 'ChatGPT|1797313320362'].join('\n')
  )
  assert.deepEqual([...names], ['claude', 'chatgpt'], '提权进程读不到 StartTime 也不能当成没在跑')
  assert.equal(starts.size, 1)
  assert.equal(starts.get('chatgpt'), 1797313320362)
})

test('macOS 启动时间：etimes 秒数换算成毫秒，带空格的路径取最后一段', () => {
  const now = 1_800_000_000_000
  const output = [
    '/Applications/Claude.app/Contents/MacOS/Claude 120',
    '/Applications/AIGC Studio.app/Contents/MacOS/AIGC Studio 5',
    'garbage',
    ''
  ].join('\n')

  const { names, starts } = parsePsElapsed(output, now)
  assert.equal(starts.get('claude'), now - 120_000)
  assert.equal(starts.get('aigc studio'), now - 5_000)
  assert.equal(starts.size, 2)
  assert.deepEqual([...names].sort(), ['aigc studio', 'claude'])
})

test('目标启动时间取声明名里最早的一个；一个都没在跑时为空', () => {
  const starts = new Map([
    ['chatgpt', 2000],
    ['codex', 1000]
  ])
  assert.equal(targetStartTime(['ChatGPT', 'Codex'], starts), 1000)
  assert.equal(targetStartTime(['ChatGPT'], starts), 2000)
  assert.equal(targetStartTime(['echo-hand'], starts), undefined)
})
