import { homedir } from 'node:os'
import { join } from 'node:path'
import type { LocalTargetId } from '../../shared/local'

/**
 * DeepSeek 官方页面：只作为安装包清单的来源标注，绝不作为「打开」动作。
 * DeepSeek Harness / DSH Desktop 是装在本机的桌面应用，需要检测安装、下载安装与版本更新。
 */
export const DEEPSEEK_OFFICIAL_URL = 'https://www.deepseek.com/harness/'

/** Loop 官方发布页：安装包与版本号都在 GitHub Releases（`lei-q/loop-releases`） */
export const LOOP_RELEASES_URL = 'https://github.com/lei-q/loop-releases/releases/latest'
/** CallFans Lite 发布页：安装包与版本号都在 GitHub Releases（`lei-q/callfans-lite`） */
export const CALLFANS_LITE_RELEASES_URL = 'https://github.com/lei-q/callfans-lite/releases/latest'

/**
 * 官方分发域名白名单：第三方打包站、网盘镜像一律不认，杜绝中间下载器。
 *
 * 按应用分开而不是一张全局表：Claude 桌面端与 Claude Code 的官方安装包按地区分发，
 * 国内不可达，也没有可稳定直链的托管路径，所以这两个目标**没有**任何允许的下载域名——
 * 清单里就算写了直链也会被丢掉，界面据此显示「去官网安装」。
 */
const OFFICIAL_DOWNLOAD_HOSTS: Partial<Record<LocalTargetId, string[]>> = {
  deepseek: ['deepseek.com', 'github.com'],
  chatgpt: ['oaistatic.com'],
  loop: ['github.com', 'objects.githubusercontent.com'],
  'aigc-studio': ['github.com', 'objects.githubusercontent.com'],
  'callfans-lite': ['github.com', 'objects.githubusercontent.com']
}

/** GitHub 上的直链只认官方组织：DeepSeek 的发行版、自家 AIGC Studio 与 Loop 的 Release */
const OFFICIAL_GITHUB_ORGS: Partial<Record<LocalTargetId, RegExp>> = {
  deepseek: /^\/deepseek-ai\//i,
  'aigc-studio': /^\/lei-q\//i,
  loop: /^\/lei-q\//i,
  'callfans-lite': /^\/lei-q\//i
}

/**
 * 这个目标的安装包直链是否来自官方渠道。
 * 未登记的目标一律返回 false：新增目标必须先在这里明确登记分发域名。
 */
export function isOfficialDownloadFor(targetId: LocalTargetId, raw: string | undefined): boolean {
  if (!raw) return false
  const hosts = OFFICIAL_DOWNLOAD_HOSTS[targetId]
  if (!hosts?.length) return false
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return false
    const host = url.hostname.toLowerCase()
    if (!hosts.some((item) => host === item || host.endsWith(`.${item}`))) return false
    const org = OFFICIAL_GITHUB_ORGS[targetId]
    if (org && (host === 'github.com' || host.endsWith('.github.com'))) {
      return org.test(url.pathname)
    }
    return true
  } catch {
    return false
  }
}

/**
 * DeepSeek 专用入口（保留旧签名）：官网 harness 页只提供 npx 与 GitHub 源码，
 * 网上那些「Windows 客户端下载」是社区/第三方打包，不能进 Onekit 的下载链路。
 */
export function isOfficialDownloadUrl(raw: string | undefined): boolean {
  return isOfficialDownloadFor('deepseek', raw)
}

const home = homedir()
const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'

const userApplications = join(home, 'Applications')
const localAppData = process.env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local')
const appData = process.env['APPDATA'] ?? join(home, 'AppData', 'Roaming')
const programFiles = process.env['PROGRAMFILES'] ?? 'C:\\Program Files'

/**
 * macOS 的安装位置候选：系统级 /Applications + 用户级 ~/Applications。
 *
 * 抽成常量有两个原因：
 *   1. TARGETS 是在模块加载时按当前平台固化的，Windows 上跑测试拿不到 mac 分支；
 *      单独导出后，单测可以直接断言这份候选，不必真机；
 *   2. 无管理员权限时安装器会把 app 放进 ~/Applications，只查 /Applications 会漏。
 */
export const MAC_EXECUTABLES: Record<string, string[]> = {
  claude: ['/Applications/Claude.app', join(userApplications, 'Claude.app')],
  chatgpt: ['/Applications/ChatGPT.app', join(userApplications, 'ChatGPT.app')],
  deepseek: [
    '/Applications/DeepSeek Harness.app',
    '/Applications/DSH Desktop.app',
    join(userApplications, 'DeepSeek Harness.app'),
    join(userApplications, 'DSH Desktop.app')
  ],
  loop: ['/Applications/Loop.app', join(userApplications, 'Loop.app')],
  'aigc-studio': [
    '/Applications/AIGC Studio.app',
    '/Applications/AIGC-Studio.app',
    join(userApplications, 'AIGC Studio.app')
  ],
  'callfans-lite': [
    '/Applications/CallFans Lite.app',
    join(userApplications, 'CallFans Lite.app')
  ],
}

/** 取某个目标在 mac 上的安装位置候选 */
export function macExecutables(id: LocalTargetId): string[] {
  return MAC_EXECUTABLES[id] ?? []
}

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
   * Windows 进程名（不含 .exe），用于判断应用是否正在运行。
   * CLI 目标不填：claude.exe 与桌面 Claude 同名，按名字分不清，会误判。
   */
  processNames?: string[]
  /**
   * macOS 进程名：没有 .exe 后缀，大小写也与 Windows 不同（Claude / ChatGPT）。
   * 不填时回落 processNames —— 两边同名的目标（Loop、DeepSeek）不用重复写。
   */
  macProcessNames?: string[]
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
        ? macExecutables('claude')
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [],
    configFormat: 'json',
    managedKeys: [],
    appxNames: ['Claude'],
    startAppPattern: /^Claude$/i,
    processNames: ['claude'],
    macProcessNames: ['Claude'],
    // 官方 exe 按地区分发（downloads.claude.ai 国内不可达），claude.com/download 可打开并给出商店/安装包入口
    downloadPageUrl: 'https://claude.com/download'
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
        ? macExecutables('chatgpt')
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
    macProcessNames: ['ChatGPT'],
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
    downloadPageUrl: 'https://code.claude.com/docs/en/setup',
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
        ? macExecutables('deepseek')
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
    macProcessNames: ['DeepSeek Harness', 'DSH Desktop', 'DeepSeek'],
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
        ? macExecutables('loop')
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
    // mac 上 Tauri 二进制同样叫 echo-hand；再兜一个小写的 loop（部分版本的主进程名）
    macProcessNames: ['echo-hand', 'Loop', 'loop'],
    downloadPageUrl: LOOP_RELEASES_URL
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
        ? macExecutables('aigc-studio')
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [],
    configFormat: 'json',
    managedKeys: [],
    registryNames: ['AIGC Studio', 'AIGC 创作台', 'callfans-aigc-studio'],
    executableNames: ['AIGC Studio.exe', 'AIGC-Studio.exe', 'aigc-studio.exe'],
    // 本机实测（2026-12-15）：进程名就是产品名，带空格。
    // 之前留空是怕误判别的 Electron 应用，但 Electron 主进程名取自 productName，
    // 「AIGC Studio」这个组合足够具体，不会撞上其它应用。
    processNames: ['AIGC Studio'],
    // mac 上 Electron 应用以产品名作为进程名（带空格）
    macProcessNames: ['AIGC Studio'],
    downloadPageUrl: 'https://github.com/lei-q/callfans-aigc-studio/releases/latest'
  },
  {
    id: 'callfans-lite',
    label: 'CallFans Lite',
    kind: 'desktop',
    binaries: [],
    // Electron + NSIS per-user 安装（electron-builder：productName CallFans Lite）。
    // 默认落在 %LOCALAPPDATA%\Programs\CallFans Lite；用户改过安装目录时靠卸载注册表兜底。
    executables: isWin
      ? [
          join(localAppData, 'Programs', 'CallFans Lite', 'CallFans Lite.exe'),
          join(localAppData, 'CallFans Lite', 'CallFans Lite.exe'),
          join(programFiles, 'CallFans Lite', 'CallFans Lite.exe')
        ]
      : isMac
        ? macExecutables('callfans-lite')
        : [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    // AI 机器人的模型与密钥在 ~/.callfans/config/ai-models.json（应用自己的设置页）
    configFiles: [],
    configFormat: 'json',
    managedKeys: [],
    registryNames: ['CallFans Lite'],
    executableNames: ['CallFans Lite.exe', 'callfans-lite.exe'],
    startAppPattern: /^CallFans Lite$/i,
    processNames: ['CallFans Lite'],
    macProcessNames: ['CallFans Lite'],
    downloadPageUrl: CALLFANS_LITE_RELEASES_URL
  }
]

/** 受管键白名单（S3 写入时复用同一份定义） */
export const MANAGED_ENV_KEYS = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'] as const

export function findTarget(id: LocalTargetId): LocalTarget | undefined {
  return TARGETS.find((target) => target.id === id)
}

/**
 * 按平台取进程名。
 *
 * Windows 的进程名带 .exe、mac 不带，大小写也不同（Claude / ChatGPT）；
 * 目标没写 macProcessNames 时回落 Windows 那组，因为多数小写名字两边通用。
 */
export function processNamesFor(
  target: LocalTarget,
  platform: NodeJS.Platform = process.platform
): string[] {
  if (platform === 'darwin') return target.macProcessNames ?? target.processNames ?? []
  return target.processNames ?? []
}

/**
 * Claude 桌面端的数据目录：第三方部署模式落在 Claude-3p，标准安装落在 Claude。
 *
 * 抽成纯函数是为了能在 Windows 上断言 mac 的落点——真机上写一次才算数，
 * 但路径算错（少一层 Application Support、用了反斜杠）这种错误不必等 mac。
 * mac 上只有 `~/Library/Application Support/Claude` 一处：那边没有 3p 变体。
 */
export function claudeDataDirsFor(
  platform: NodeJS.Platform,
  paths: { home: string; localAppData: string; appData: string }
): string[] {
  if (platform === 'darwin') {
    return [join(paths.home, 'Library', 'Application Support', 'Claude')]
  }
  return [
    join(paths.localAppData, 'Claude-3p'),
    join(paths.localAppData, 'Claude'),
    join(paths.appData, 'Claude')
  ]
}

export const CLAUDE_DATA_DIRS = claudeDataDirsFor(
  process.platform,
  { home, localAppData, appData }
)
