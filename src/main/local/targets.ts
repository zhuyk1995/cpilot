import { homedir } from 'node:os'
import { join } from 'node:path'
import type { LocalTargetId } from '../../shared/local'

const home = homedir()
const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'

const localAppData = process.env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local')
const appData = process.env['APPDATA'] ?? join(home, 'AppData', 'Roaming')
const programFiles = process.env['PROGRAMFILES'] ?? 'C:\\Program Files'

export interface LocalTarget {
  id: LocalTargetId
  label: string
  /** PATH 中按名称查找的命令 */
  binaries: string[]
  /** 已知安装位置的绝对路径候选（GUI 启动时 PATH 常与终端不一致） */
  executables: string[]
  /** 版本探测参数；为空表示该目标不提供版本命令 */
  versionArgs: string[]
  versionPattern: RegExp
  /** 主配置文件候选，按顺序取第一个存在的 */
  configFiles: string[]
  /** 配置文件格式：json 走 env 对象，toml 走段内键值 */
  configFormat: 'json' | 'toml'
  /** TOML 目标段名（仅 configFormat = toml 时使用） */
  configSection?: string
  /** 受管环境变量键：仅用于判断"是否已接入"，不做写入 */
  managedKeys: string[]
}

/**
 * 受管目标注册表。
 * 路径全部来自本机实测 + 各安装器的默认落点，未实测的一律标注在 error 里，不静默猜测。
 */
export const TARGETS: LocalTarget[] = [
  {
    id: 'claude',
    label: 'Claude',
    binaries: [],
    executables: isWin
      ? [join(localAppData, 'AnthropicClaude', 'claude.exe'), join(programFiles, 'Claude', 'Claude.exe')]
      : isMac
        ? ['/Applications/Claude.app']
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [],
    configFormat: 'json',
    managedKeys: []
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    binaries: [],
    executables: isWin
      ? [
          join(localAppData, 'Programs', 'ChatGPT', 'ChatGPT.exe'),
          join(localAppData, 'ChatGPT', 'ChatGPT.exe'),
          join(programFiles, 'ChatGPT', 'ChatGPT.exe')
        ]
      : isMac
        ? ['/Applications/ChatGPT.app']
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [],
    configFormat: 'json',
    managedKeys: []
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    binaries: ['claude'],
    executables: isWin
      ? [
          join(home, '.local', 'bin', 'claude.exe'),
          join(home, '.local', 'bin', 'claude'),
          join(appData, 'npm', 'claude.cmd')
        ]
      : [join(home, '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude'],
    versionArgs: ['--version'],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [join(home, '.claude', 'settings.json'), join(home, '.claude', 'settings.local.json')],
    configFormat: 'json',
    managedKeys: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN']
  }
]

/** 受管键白名单（S3 写入时复用同一份定义） */
export const MANAGED_ENV_KEYS = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'] as const
