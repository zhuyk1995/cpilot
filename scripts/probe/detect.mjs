#!/usr/bin/env node
/**
 * 不启动 Electron，直接跑一遍真实的「本机应用探测」，打印每个应用的状态。
 *
 * 用途：现场排障（客户机器上装完跑一次就知道认没认到、版本是多少、是否在跑），
 * 以及验证 detect 的改动，不必出包。
 *
 * 用法：
 *   node --experimental-loader ./scripts/probe/loader.mjs ./scripts/probe/detect.mjs
 *   node --experimental-loader ./scripts/probe/loader.mjs ./scripts/probe/detect.mjs --restart loop
 */
import { execFileSync } from 'node:child_process'
import { detectLocal, detectLocalFast } from '../../src/main/local/detect.ts'
import { setInventoryCacheDir } from '../../src/main/local/inspect.ts'
import { restartApp } from '../../src/main/local/process.ts'

const argv = process.argv.slice(2)
const restartIndex = argv.indexOf('--restart')
const restartTarget = restartIndex >= 0 ? argv[restartIndex + 1] : undefined

const userDataDir = process.env.CPILOT_USER_DATA || `${process.env.APPDATA}/cpilot`

const pidOf = (exe) => {
  try {
    const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${exe}`, '/FO', 'CSV', '/NH'], {
      encoding: 'utf8'
    })
    return /","(\d+)"/.exec(out)?.[1] ?? '-'
  } catch {
    return '-'
  }
}

// 与主进程一致：先告诉清单缓存落盘在哪，fast 阶段才能吃到上次的快照
setInventoryCacheDir(userDataDir)

const fast = await detectLocalFast(userDataDir)
console.log(`fast: ${fast.durationMs}ms  stale=${fast.stale}  apps=${fast.apps.length}`)

const report = await detectLocal(true, userDataDir)
console.log(`full: ${report.durationMs}ms  userData=${userDataDir}`)
for (const app of report.apps) {
  console.log(
    [
      app.id.padEnd(12),
      (app.installed ? '已安装' : '未安装').padEnd(6),
      (app.version ?? '-').padEnd(12),
      (app.running ? '运行中' : '未运行').padEnd(5),
      (app.installSource ?? '-').padEnd(5),
      app.binaryPath ?? ''
    ].join(' ')
  )
}

if (restartTarget) {
  const state = report.apps.find((app) => app.id === restartTarget)
  if (!state) {
    console.log(`未找到目标 ${restartTarget}`)
    process.exit(1)
  }
  const before = state.binaryPath ? pidOf(state.binaryPath.split(/[\\/]/).pop()) : '-'
  const started = Date.now()
  const result = await restartApp(state)
  console.log(`restart ${restartTarget}: ${JSON.stringify(result)} 耗时 ${Date.now() - started}ms`)
  await new Promise((resolve) => setTimeout(resolve, 3000))
  const after = await detectLocal(true, userDataDir)
  const next = after.apps.find((app) => app.id === restartTarget)
  const afterPid = state.binaryPath ? pidOf(state.binaryPath.split(/[\\/]/).pop()) : '-'
  console.log(`重启前 pid=${before} → 重启后 pid=${afterPid} running=${next?.running}`)
}
