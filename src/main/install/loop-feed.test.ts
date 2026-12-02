import assert from 'node:assert/strict'
import test from 'node:test'
import { parseLoopDirectory } from './loop-feed.ts'

const PAGE = `<meta name="viewport" content="width=device-width" /><title>文件共享</title><body>
<ul>
<li><a href='..'>..</a></li>
<li><a href='Loop_0.1.22_windows_x64-setup.exe'>Loop&#0095;0&#0046;1&#0046;22&#0095;windows&#0095;x64&#0095;setup&#0046;exe</a></li>
<li><a href='notes.txt'>notes.txt</a></li>
</ul>`

test('从分发目录解析 Loop 版本与直链', () => {
  const release = parseLoopDirectory(PAGE)
  assert.equal(release?.version, '0.1.22')
  assert.equal(release?.fileName, 'Loop_0.1.22_windows_x64-setup.exe')
  assert.equal(release?.downloadUrl, 'https://share.callfansai.com/loop/Loop_0.1.22_windows_x64-setup.exe')
})

test('目录里出现多版本时取最新的一个', () => {
  const html = `${PAGE}\n<li><a href="Loop_0.2.0_windows_x64-setup.exe">Loop 0.2.0</a></li>`
  const release = parseLoopDirectory(html)
  assert.equal(release?.version, '0.2.0')
  assert.equal(release?.downloadUrl, 'https://share.callfansai.com/loop/Loop_0.2.0_windows_x64-setup.exe')
})

test('没有匹配的安装包时返回 undefined', () => {
  assert.equal(parseLoopDirectory('<ul><li><a href="readme.txt">readme</a></li></ul>'), undefined)
})

test('支持自定义分发目录地址', () => {
  const release = parseLoopDirectory(PAGE, 'https://mirror.example.com/loop')
  assert.equal(release?.downloadUrl, 'https://mirror.example.com/loop/Loop_0.1.22_windows_x64-setup.exe')
})
