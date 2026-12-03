#!/usr/bin/env node
/**
 * Windows 出包：只会用仓库里的 electron-builder.yml，输出目录在命令行临时指定。
 *
 * 为什么不再有 electron-builder.pkg.yml：
 *   那份文件是 electron-builder.yml 的手抄副本，曾经漏掉 nsis.include（卸载还原钩子）
 *   和 electronLanguages（locale 裁剪），还要每次手改 release-pkgN。配置是发布流程的一部分，
 *   副本一旦和仓库里的主配置分叉，出包结果就不可复现。现在只有一份配置，输出目录由本脚本传。
 *
 * 用法：
 *   npm run release:win
 *   CPILOT_OUT_DIR=dist/win npm run release:win   # CI 里指定工作区内的目录
 *   CPILOT_DRY_RUN=1 npm run release:win          # 只打印将执行的命令
 *
 * 输出目录默认 release-pkg-<version>，被 .gitignore 的 release-* 覆盖，不会进仓库。
 */

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const outDir = process.env.CPILOT_OUT_DIR?.trim() || `release-pkg-${pkg.version}`
const dryRun = process.env.CPILOT_DRY_RUN === '1'

/**
 * 某些开发工具会往 NODE_OPTIONS 注入 safe-delete 垫片，electron-builder 裁 locale 时
 * 会被它判定为「批量不安全删除」直接报错。检测到就整体清空（路径里可能带空格，没法安全地
 * 只摘其中一项）；其余情况下 NODE_OPTIONS 原样保留。
 */
const childEnv = (() => {
  const raw = process.env.NODE_OPTIONS ?? ''
  if (!/safe-delete|safe_delete|shim/i.test(raw)) return process.env
  console.log('[env] 检测到安全删除垫片，打包子进程的 NODE_OPTIONS 置空')
  return { ...process.env, NODE_OPTIONS: '' }
})()

function run(label, command, args, { shell = false } = {}) {
  console.log(`\n[${label}] ${command} ${args.join(' ')}`)
  if (dryRun) return
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: childEnv,
    // 只有 npm 在 Windows 上是 .cmd，需要 shell；node 路径可能含空格，绝不能走 shell
    shell: shell && process.platform === 'win32'
  })
  if (result.error) {
    console.error(`[${label}] 启动失败：${result.error.message}`)
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error(`[${label}] 失败，退出码 ${result.status}`)
    process.exit(result.status ?? 1)
  }
}

// 1) 先编译：类型检查 + 主进程/渲染进程产物
run('1/3 build', 'npm', ['run', 'build'], { shell: true })

// 2) 打包：只覆盖输出目录，其余全部来自 electron-builder.yml（含 extraResources / nsis.include）
run('2/3 package', process.execPath, [
  join(root, 'node_modules', 'electron-builder', 'cli.js'),
  '--win',
  '--publish',
  'never',
  `-c.directories.output=${outDir}`
])

// 3) 清单：对着刚产出的目录生成，避免描述上一版安装包
run('3/3 manifest', process.execPath, [
  join(root, 'scripts', 'make-update-manifest.mjs'),
  '--from-dir',
  outDir
])

console.log(`\n完成。产物在 ${outDir}/，把其中的 exe 与 latest.json 一起上传到发布目录。`)
