import assert from 'node:assert/strict'
import test from 'node:test'
import { matchRunning, parseTasklistCsv } from './process-names.ts'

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
