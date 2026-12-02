import assert from 'node:assert/strict'
import test from 'node:test'
import { matchRunning, parsePsComm, parseTasklistCsv } from './process-names.ts'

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
