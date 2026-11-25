import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { LocalAppState, LocalReport } from '../../shared/local'
import { readDesktopVersion } from './exe-version'
import { TARGETS, type LocalTarget } from './targets'

const isWin = process.platform === 'win32'

/** 手工扫 PATH，不用 shell，避免 GUI 进程与终端 PATH 不一致时结果飘忽 */
function resolveFromPath(name: string): string | undefined {
  const raw = process.env['PATH'] ?? ''
  const dirs = raw.split(isWin ? ';' : ':').filter(Boolean)
  const exts = isWin ? (process.env['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean) : ['']
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, name + (isWin ? ext.toLowerCase() : ''))
      if (existsSync(candidate)) return candidate
      if (isWin) {
        const upper = join(dir, name + ext.toUpperCase())
        if (existsSync(upper)) return upper
      }
    }
  }
  return undefined
}

function resolveBinary(target: LocalTarget): string | undefined {
  for (const candidate of target.executables) {
    if (existsSync(candidate)) return candidate
  }
  for (const name of target.binaries) {
    const hit = resolveFromPath(name)
    if (hit) return hit
  }
  return undefined
}

/** 读版本号：带超时，失败一律降级为 undefined，绝不让探测卡住界面 */
function readVersion(exe: string, args: string[], pattern: RegExp): Promise<string | undefined> {
  if (args.length === 0) return Promise.resolve(undefined)

  const isScript = isWin && /\.(cmd|bat)$/i.test(exe)
  const command = isScript ? `"${exe}"` : exe

  return new Promise((resolve) => {
    const options = {
      timeout: 4000,
      windowsHide: true,
      encoding: 'utf8' as const,
      maxBuffer: 1024 * 1024,
      shell: isScript
    }
    try {
      execFile(command, args, options, (error, stdout, stderr) => {
        const output = `${stdout ?? ''} ${stderr ?? ''}`
        if (error && !output.trim()) {
          resolve(undefined)
          return
        }
        resolve(pattern.exec(output)?.[1])
      })
    } catch {
      resolve(undefined)
    }
  })
}

interface ConfigInspection {
  configPath?: string
  configExists: boolean
  connected: boolean
  keyFingerprint?: string
  error?: string
}

/** 兼容 JSON 与 TOML 两种写法，只取值的末 4 位用于展示 */
const TOKEN_VALUE_PATTERN = /ANTHROPIC_AUTH_TOKEN["']?\s*[:=]\s*["']([^"']+)["']/

/**
 * 只判断"文件是否存在""受管键是否出现"，并额外取密钥末 4 位作为指纹。
 * 完整键值不离开本函数：不写日志、不进 IPC 返回值、不进渲染层。
 */
async function inspectConfig(files: string[], managedKeys: string[]): Promise<ConfigInspection> {
  if (files.length === 0) {
    return { configExists: false, connected: false }
  }

  const configPath = files[0]
  const existing = files.find((file) => existsSync(file))
  if (!existing) {
    return { configPath, configExists: false, connected: false }
  }

  try {
    const text = await readFile(existing, 'utf8')
    const connected = managedKeys.some((key) => text.includes(key))
    const keyFingerprint = connected ? TOKEN_VALUE_PATTERN.exec(text)?.[1]?.slice(-4) : undefined
    return {
      configPath: existing,
      configExists: true,
      connected,
      keyFingerprint
    }
  } catch (error) {
    return {
      configPath: existing,
      configExists: true,
      connected: false,
      error: error instanceof Error ? error.message : 'read failed'
    }
  }
}

async function detectTarget(target: LocalTarget): Promise<LocalAppState> {
  const binaryPath = resolveBinary(target)
  const installed = Boolean(binaryPath)

  let version: string | undefined
  let error: string | undefined

  if (binaryPath) {
    try {
      if (target.versionArgs.length > 0) {
        // CLI 目标：跑 --version
        version = await readVersion(binaryPath, target.versionArgs, target.versionPattern)
        if (!version) error = 'version unavailable'
      } else {
        // 桌面端：读 exe / .app 元数据；读不到是常态，不记为故障
        version = await readDesktopVersion(binaryPath)
      }
    } catch (e) {
      error = e instanceof Error ? e.message : 'version probe failed'
    }
  }

  const config = await inspectConfig(target.configFiles, target.managedKeys)

  return {
    id: target.id,
    label: target.label,
    installed,
    version,
    binaryPath,
    configPath: config.configPath,
    configExists: config.configExists,
    connected: config.connected,
    keyFingerprint: config.keyFingerprint,
    error: error ?? config.error
  }
}

/** 只读探测：不写文件、不启动应用、不读密钥内容 */
export async function detectLocal(): Promise<LocalReport> {
  const startedAt = Date.now()
  const apps = await Promise.all(TARGETS.map((target) => detectTarget(target)))

  return {
    platform: process.platform,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    apps
  }
}
