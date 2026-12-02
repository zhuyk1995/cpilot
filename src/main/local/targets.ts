import { homedir } from 'node:os'
import { join } from 'node:path'
import type { LocalTargetId } from '../../shared/local'

/**
 * DeepSeek 官方页面：只作为安装包清单的来源标注，绝不作为「打开」动作。
 * DeepSeek Harness / DSH Desktop 是装在本机的桌面应用，需要检测安装、下载安装与版本更新。
 */
export const DEEPSEEK_OFFICIAL_URL = 'https://www.deepseek.com/harness/'

/** Loop 官方分发目录（同一目录既列出安装包，也用于检查最新版本） */
export const LOOP_DOWNLOAD_DIR = 'https://share.callfansai.com/loop/'

/** 官方分发域名白名单：第三方打包站、网盘镜像一律不认，杜绝中间下载器 */
const OFFICIAL_DOWNLOAD_HOSTS = ['deepseek.com', 'github.com', 'objects.githubusercontent.com']

/**
 * 安装包直链是否来自官方渠道。
 * 官网 harness 页目前只提供 npx 与 GitHub 源码，没有 exe 直链；
 * 网上那些「Windows 客户端下载」是社区/第三方打包，不能进 CPilot 的下载链路。
 */
export function isOfficialDownloadUrl(raw: string | undefined): boolean {
  if (!raw) return false
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return false
    const host = url.hostname.toLowerCase()
    const allowed = OFFICIAL_DOWNLOAD_HOSTS.some(
      (item) => host === item || host.endsWith(`.${item}`)
    )
    if (!allowed) return false
    // GitHub 只接受 DeepSeek 官方组织下的 Release
    if (host === 'github.com' || host.endsWith('.github.com')) {
      return /^\/deepseek-ai\//i.test(url.pathname)
    }
    return true
  } catch {
    return false
  }
}

const home = homedir()
const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'

const localAppData = process.env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local')
const appData = process.env['APPDATA'] ?? join(home, 'AppData', 'Roaming')
const programFiles = process.env['PROGRAMFILES'] ?? 'C:\\Program Files'

export interface LocalTarget {
  id: LocalTargetId
  label: string
  /** desktop 走 GUI 启动（AUMID/exe），cli 走终端 */
  kind?: 'desktop' | 'cli' | 'web'
  /** PATH 中按名称查找的命令 */
  binaries: string[]
  /** 已知安装位置的绝对路径候选（GUI 启动时 PATH 常与终端不一致） */
  executables: string[]
  /** 版本探测参数；为空表示读 exe 元数据 */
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
  /** MSIX 包名：Windows 上据此查 Get-AppxPackage */
  appxNames?: string[]
  /**
   * 卸载注册表里的 DisplayName（控制面板看到的名字）。
   * 传统安装器（NSIS / Tauri）会写 InstallLocation 与 DisplayIcon，
   * 装在默认目录、主程序又不叫「Loop.exe」时靠它兜底，比穷举路径可靠。
   */
  registryNames?: string[]
  /** 安装目录里可能的启动程序名，按顺序取第一个存在的（配合 registryNames 使用） */
  executableNames?: string[]
  /** 开始菜单项名称匹配，用来取 AUMID 启动 */
  startAppPattern?: RegExp
  /** 清单里的官方页面信息，仅作元数据；不会自动打开 */
  downloadPageUrl?: string
  /** 终端里用于启动 CLI 的命令名 */
  cliCommand?: string
  /**
   * 进程名（不含 .exe），用于判断应用是否正在运行。
   * CLI 目标不填：claude.exe 与桌面 Claude 同名，按名字分不清，会误判。
   */
  processNames?: string[]
}

/**
 * 受管目标注册表。
 * 路径全部来自本机实测 + 各安装器默认落点，未实测的一律标注在 error 里，不静默猜测。
 *
 * 本机实测（2026-11-27，Windows 11）：
 *   Claude 桌面版 = MSIX 包 Claude（4.23118.1），数据目录 %LOCALAPPDATA%\Claude-3p
 *   ChatGPT 桌面版 = MSIX 包 OpenAI.Codex（26.1120.5083），配置 ~/.codex/config.toml
 *   Claude Code = %USERPROFILE%\.local\bin\claude.exe，配置 ~/.claude/settings.json
 *   DeepSeek = 官方 DeepSeek Harness / DSH Desktop 桌面客户端（NSIS 免管理员安装），
 *              候选路径按常见落点列出，命中不到就如实显示「未安装」
 */
export const TARGETS: LocalTarget[] = [
  {
    id: 'claude',
    label: 'Claude',
    kind: 'desktop',
    binaries: [],
    executables: isWin
      ? [
          join(localAppData, 'AnthropicClaude', 'claude.exe'),
          join(programFiles, 'Claude', 'Claude.exe')
        ]
      : isMac
        ? ['/Applications/Claude.app']
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [],
    configFormat: 'json',
    managedKeys: [],
    appxNames: ['Claude'],
    startAppPattern: /^Claude$/i,
    processNames: ['claude'],
    downloadPageUrl: 'https://claude.ai/download'
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    kind: 'desktop',
    binaries: [],
    executables: isWin
      ? [
          join(localAppData, 'Programs', 'ChatGPT', 'ChatGPT.exe'),
          join(localAppData, 'ChatGPT', 'ChatGPT.exe'),
          join(programFiles, 'ChatGPT', 'ChatGPT.exe'),
          join(localAppData, 'OpenAI', 'Codex', 'bin', 'ChatGPT.exe')
        ]
      : isMac
        ? ['/Applications/ChatGPT.app']
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [join(home, '.codex', 'config.toml')],
    configFormat: 'toml',
    configSection: 'shell_environment_policy.set',
    managedKeys: ['OPENAI_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
    appxNames: ['OpenAI.Codex', 'ChatGPT'],
    startAppPattern: /^(ChatGPT|OpenAI)/i,
    processNames: ['ChatGPT', 'Codex'],
    downloadPageUrl: 'https://chatgpt.com/download'
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    kind: 'cli',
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
    managedKeys: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'],
    downloadPageUrl: 'https://docs.claude.com/en/docs/claude-code/setup',
    cliCommand: 'claude'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'desktop',
    binaries: [],
    executables: isWin
      ? [
          join(localAppData, 'Programs', 'DSH Desktop', 'DSH Desktop.exe'),
          join(localAppData, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
          join(localAppData, 'Programs', 'DeepSeek', 'DeepSeek.exe'),
          join(localAppData, 'DeepSeek', 'DeepSeek.exe'),
          join(programFiles, 'DeepSeek Harness', 'DeepSeek Harness.exe'),
          join(programFiles, 'DeepSeek', 'DeepSeek.exe')
        ]
      : isMac
        ? ['/Applications/DeepSeek Harness.app', '/Applications/DSH Desktop.app']
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [],
    configFormat: 'json',
    managedKeys: [],
    appxNames: ['DeepSeek', 'DeepSeekHarness', 'DSHDesktop'],
    // DeepSeek 桌面端是 NSIS 安装，注册表里能拿到真实安装目录（含自定义目录安装的情况）
    registryNames: ['DeepSeek', 'DeepSeek Harness', 'DSH Desktop'],
    executableNames: ['DeepSeek.exe', 'DeepSeek Harness.exe', 'DSH Desktop.exe'],
    startAppPattern: /^(DeepSeek Harness|DSH Desktop|DeepSeek|dsh)/i,
    processNames: ['DSH Desktop', 'DeepSeek Harness', 'DeepSeek'],
    downloadPageUrl: DEEPSEEK_OFFICIAL_URL
  },
  {
    id: 'loop',
    label: 'Loop',
    kind: 'desktop',
    binaries: [],
    // Tauri + NSIS per-user 安装：默认落在 %LOCALAPPDATA%\Loop。
    // 0.1.22 起主程序改名为 echo-hand.exe（ProductName 仍是 Loop，loop-agent.exe 是它拉起的运行时），
    // 只认 Loop.exe 会把装好的机器判成「未安装」，所以两个名字都留着。
    executables: isWin
      ? [
          join(localAppData, 'Loop', 'echo-hand.exe'),
          join(localAppData, 'Loop', 'Loop.exe'),
          join(localAppData, 'Programs', 'Loop', 'Loop.exe'),
          join(localAppData, 'Programs', 'Loop', 'echo-hand.exe'),
          join(programFiles, 'Loop', 'Loop.exe')
        ]
      : isMac
        ? ['/Applications/Loop.app']
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [],
    configFormat: 'json',
    managedKeys: [],
    appxNames: ['Loop'],
    registryNames: ['Loop'],
    executableNames: ['echo-hand.exe', 'Loop.exe'],
    startAppPattern: /^Loop$/i,
    // 0.1.22 的界面进程是 echo-hand；老版本叫 Loop。loop-agent 是常驻代理，不代表界面在跑
    processNames: ['echo-hand', 'Loop'],
    downloadPageUrl: LOOP_DOWNLOAD_DIR
  },
  {
    id: 'aigc-studio',
    label: 'AIGC Studio',
    kind: 'desktop',
    binaries: [],
    // GitHub Releases 的 NSIS 安装包；实际落点等真机装一次再补精确路径，
    // 现在靠卸载注册表（DisplayName + InstallLocation）兜底，不猜进程名。
    executables: isWin
      ? [
          join(localAppData, 'Programs', 'AIGC Studio', 'AIGC Studio.exe'),
          join(localAppData, 'Programs', 'AIGC-Studio', 'AIGC-Studio.exe'),
          join(localAppData, 'AIGC Studio', 'AIGC Studio.exe'),
          join(programFiles, 'AIGC Studio', 'AIGC Studio.exe')
        ]
      : isMac
        ? ['/Applications/AIGC Studio.app']
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [],
    configFormat: 'json',
    managedKeys: [],
    registryNames: ['AIGC Studio', 'AIGC 创作台', 'callfans-aigc-studio'],
    executableNames: ['AIGC Studio.exe', 'AIGC-Studio.exe', 'aigc-studio.exe'],
    // 进程名未知：留空，避免把别的 Electron 应用误判成它
    processNames: [],
    downloadPageUrl: 'https://github.com/lei-q/callfans-aigc-studio/releases/latest'
  }
]

/** 受管键白名单（S3 写入时复用同一份定义） */
export const MANAGED_ENV_KEYS = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'] as const

export function findTarget(id: LocalTargetId): LocalTarget | undefined {
  return TARGETS.find((target) => target.id === id)
}

/** Claude 桌面端的数据目录（第三方部署模式落在 Claude-3p，标准安装落在 Claude） */
export const CLAUDE_DATA_DIRS = isWin
  ? [join(localAppData, 'Claude-3p'), join(localAppData, 'Claude'), join(appData, 'Claude')]
  : [join(home, 'Library', 'Application Support', 'Claude')]
