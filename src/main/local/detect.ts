import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import type { LocalAppState, LocalReport } from '../../shared/local'
import { isNewerVersion } from '../../shared/update.ts'
import { loadInstallers, peekInstallers, type InstallerEntry } from '../install/manifest.ts'
import { matchesInstalledChannel } from '../install/claude-feed.ts'
import { currentEnv } from '../install/platform.ts'
import { readAccess } from './access.ts'
import { readAccessWrites } from './access-writes.ts'
import { timeOf } from '../../shared/restart.ts'
import { readInstallHints, recordInstallHints, type InstallHint } from './install-hints.ts'
import { resolveFromRegistry } from './install-locate.ts'
import { readRunningState } from './process.ts'
import { readAppIcon } from './app-icon.ts'
import { readDesktopVersion } from './exe-version.ts'
import {
  normalizeVersion,
  peekWindowsInventory,
  queryWindowsInventory,
  resolveByPaths,
  type WindowsInventory
} from './inspect.ts'
import { TARGETS, type LocalTarget } from './targets.ts'

const isWin = process.platform === 'win32'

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

/** 清单版本与本机版本比较：本机版本未知（网页应用）时不提示更新 */
function withUpdate(state: LocalAppState): LocalAppState {
  const latestVersion = state.latestVersion?.trim() || undefined
  if (!latestVersion || !state.version) return state

  let updateAvailable = false
  try {
    updateAvailable = isNewerVersion(latestVersion, state.version)
  } catch {
    updateAvailable = false
  }
  return { ...state, latestVersion, updateAvailable }
}

async function detectTarget(
  target: LocalTarget,
  inventory: WindowsInventory,
  userDataDir: string | undefined,
  installer: InstallerEntry | undefined,
  hint: InstallHint | undefined
): Promise<LocalAppState> {
  const access = await readAccess(target.id, { userDataDir })
  const latestVersion = installer?.latestVersion?.trim() || undefined

  // 0) 上次完整探测记下的安装位置还在：直接认，不再查清单/注册表/PATH。
  //    exe 的 mtime 没变时连版本号都复用，省掉 CLI 目标一次真实的 `--version` 启动。
  if (hint?.binaryPath && existsSync(hint.binaryPath)) {
    let mtimeMs: number | undefined
    try {
      mtimeMs = statSync(hint.binaryPath).mtimeMs
    } catch {
      mtimeMs = undefined
    }
    const reusableVersion =
      hint.version !== undefined &&
      hint.binaryMtimeMs !== undefined &&
      mtimeMs !== undefined &&
      Math.abs(mtimeMs - hint.binaryMtimeMs) < 1
    // 商店包的版本只能从清单读；目录 mtime 变了（升级/重装）就退回正常探测，
    // 不要拿目录去问 ProductVersion——那会白等一次 PowerShell 超时
    if (hint.installSource !== 'appx' || reusableVersion) {
      let version = reusableVersion ? hint.version : undefined
      if (!version) {
        version =
          target.versionArgs.length > 0
            ? await readVersion(hint.binaryPath, target.versionArgs, target.versionPattern)
            : await readDesktopVersion(hint.binaryPath)
      }
      return {
        id: target.id,
        label: target.label,
        installed: true,
        version: normalizeVersion(version),
        binaryPath: hint.binaryPath,
        installSource: hint.installSource === 'appx' ? 'appx' : 'path',
        launchId: hint.launchId ?? hint.binaryPath,
        configPath: access.configPath,
        configExists: Boolean(access.configPath && existsSync(access.configPath)),
        connected: access.configured,
        keyFingerprint: access.tokenTail,
        baseUrl: access.baseUrl,
        model: access.model,
        accessPath: access.configPath,
        accessMethod: access.method,
        latestVersion,
        error: access.note
      }
    }
  }

  // 首屏还没有系统清单（首次启动 / 缓存为空）：商店包类应用无从判断，
  //    标成 pending 让界面显示「检测中…」，等后台查询回来再定，不能先报「未安装」。
  //
  //    只在 Windows 成立：macOS 没有 MSIX，清单查询本来就不跑（永远是空的），
  //    如果也走这条分支，Claude / ChatGPT 会永远停在「检测中…」——
  //    那边的判断依据是 /Applications 下的 .app 目录，直接跳到第 4 步即可。
  if (isWin && target.appxNames?.length && inventory.packages.length === 0) {
    return {
      id: target.id,
      label: target.label,
      installed: false,
      pending: true,
      installSource: 'unknown',
      configPath: access.configPath,
      configExists: Boolean(access.configPath && existsSync(access.configPath)),
      connected: access.configured,
      keyFingerprint: access.tokenTail,
      baseUrl: access.baseUrl,
      model: access.model,
      accessPath: access.configPath,
      accessMethod: access.method,
      latestVersion,
      error: access.note
    }
  }

  // 1) 商店包（MSIX/AppX）：Windows 上 Claude 与 ChatGPT 都属于这一类；macOS 上跳过
  const pkg = inventory.packages.find((item) => target.appxNames?.includes(item.name))
  if (pkg) {
    const launchId = inventory.startApps.find((app) => target.startAppPattern?.test(app.name))?.appId
    // Claude 有两条安装渠道（直装 MSIX / 微软商店），版本号体系不同（4.x 与 18.x 并存）。
    // 版本源声明了族名就必须与本机一致，否则这个「最新版本」是另一条渠道的，不能拿来比。
    const comparableLatest = matchesInstalledChannel(
      installer?.latestPackageFamily,
      pkg.familyName
    )
      ? latestVersion
      : undefined
    return {
      id: target.id,
      label: target.label,
      installed: true,
      version: normalizeVersion(pkg.version),
      binaryPath: pkg.installLocation,
      installSource: 'appx',
      launchId,
      configPath: access.configPath,
      configExists: Boolean(access.configPath),
      connected: access.configured,
      keyFingerprint: access.tokenTail,
      baseUrl: access.baseUrl,
      model: access.model,
      accessPath: access.configPath,
      accessMethod: access.method,
      latestVersion: comparableLatest,
      error: access.note ?? (launchId ? undefined : '未找到开始菜单入口，可能无法直接启动')
    }
  }


  // 3) 卸载注册表：装在默认目录、主程序名和产品名不一致时（Loop 的 echo-hand.exe）靠它兜底
  const fromRegistry = resolveFromRegistry(inventory.uninstalls, target)
  if (fromRegistry) {
    // DeepSeek 的注册表 DisplayVersion 是安装器版本（实测 1.0），不是程序版本；
    // 版本源读的是 exe 的 ProductVersion，两边必须同源才不会误报，所以优先读 exe。
    const fromExe =
      target.id === 'deepseek' ? await readDesktopVersion(fromRegistry.binaryPath) : undefined
    const version = fromExe ?? fromRegistry.version ?? (await readDesktopVersion(fromRegistry.binaryPath))
    return {
      id: target.id,
      label: target.label,
      installed: true,
      version: normalizeVersion(version),
      binaryPath: fromRegistry.binaryPath,
      installSource: 'path',
      launchId: fromRegistry.binaryPath,
      configPath: access.configPath,
      configExists: Boolean(access.configPath && existsSync(access.configPath)),
      connected: access.configured,
      keyFingerprint: access.tokenTail,
      baseUrl: access.baseUrl,
      model: access.model,
      accessPath: access.configPath,
      accessMethod: access.method,
      latestVersion,
      error: access.note
    }
  }

  // 4) 已知路径 / PATH
  const binaryPath = resolveByPaths(target.executables, target.binaries)
  if (!binaryPath) {
    // DeepSeek 兜底：桌面版没命中时，再看开始菜单。
    //
    // 必须排在这里而不是更早：Chrome 会把网页应用也注册进开始菜单
    // （AUMID 形如 `Chrome._crx_…`）。如果先判它，装了真正桌面版的机器会被
    // 一律标成「网页应用」，既读不到版本号，也永远没法提示更新。
    // 走到这里说明注册表与已知路径都没找到桌面版，此时开始菜单里的就是网页应用。
    if (target.id === 'deepseek') {
      const startApp = inventory.startApps.find((app) => target.startAppPattern?.test(app.name))
      if (startApp) {
        return {
          id: target.id,
          label: target.label,
          installed: true,
          installSource: 'pwa',
          launchId: startApp.appId,
          configPath: access.configPath,
          configExists: Boolean(access.configPath && existsSync(access.configPath)),
          connected: access.configured,
          keyFingerprint: access.tokenTail,
          baseUrl: access.baseUrl,
          model: access.model,
          accessPath: access.configPath,
          accessMethod: access.method,
          latestVersion,
          error: access.note
        }
      }
    }

    return {
      id: target.id,
      label: target.label,
      installed: false,
      installSource: 'unknown',
      configPath: access.configPath,
      configExists: false,
      connected: access.configured,
      keyFingerprint: access.tokenTail,
      baseUrl: access.baseUrl,
      model: access.model,
      accessPath: access.configPath,
      accessMethod: access.method,
      latestVersion,
      error: access.note
    }
  }


  let version: string | undefined
  let error: string | undefined

  try {
    if (target.versionArgs.length > 0) {
      version = await readVersion(binaryPath, target.versionArgs, target.versionPattern)
      if (!version) error = '版本号读取失败'
    } else {
      // 桌面端：读 exe / .app 元数据；读不到是常态，不记为故障
      version = await readDesktopVersion(binaryPath)
    }
  } catch {
    error = '版本号读取失败'
  }

  return {
    id: target.id,
    label: target.label,
    installed: true,
    version: normalizeVersion(version),
    binaryPath,
    installSource: 'path',
    launchId: binaryPath,
    configPath: access.configPath ?? target.configFiles.find((file) => existsSync(file)),
    configExists: Boolean(access.configPath && existsSync(access.configPath)),
    connected: access.configured,
    keyFingerprint: access.tokenTail,
    baseUrl: access.baseUrl,
    model: access.model,
    accessPath: access.configPath,
    accessMethod: access.method,
    latestVersion,
    error: error ?? access.note
  }
}

/** 探测公共流程：给定清单、跑所有目标、补运行状态 */
async function buildReport(
  inventory: WindowsInventory,
  userDataDir: string | undefined,
  startedAt: number,
  phase: 'fast' | 'full',
  stale = false
): Promise<LocalReport> {
  const blocking = phase === 'full'
  // 版本检查要联网（Loop 目录 / GitHub API 各 6s 超时），不能拖住本机探测：
  // 有上次的实时结果就用；没有就先用清单文件里的版本
  const live = peekInstallers()
  const installers = live ?? (await loadInstallers(false, currentEnv(), { live: false }))
  // 只在完整探测时后台预热一次，且必须确认还没有实时缓存——
  // fast 探测会被窗口聚焦反复触发，在那里预热等于每次聚焦都发一轮请求
  if (blocking && !live) void loadInstallers().catch(() => undefined)

  const hints = readInstallHints(userDataDir)
  const detected = await Promise.all(
    TARGETS.map(async (target) => {
      const state = await detectTarget(
        target,
        inventory,
        userDataDir,
        installers.find((item) => item.targetId === target.id),
        hints[target.id]
      )
      return withUpdate(state)
    })
  )
  // 完整探测是唯一可信来源：顺手把落点与版本记下来，下次 fast 直接用
  if (blocking) recordInstallHints(userDataDir, detected)
  // 补全运行状态与「我们上次写入的时间」：界面据此判断要不要提示重启
  const apps = withWriteTimes(await readRunningState(detected, { blocking }), userDataDir)

  // 图标只对已安装的应用有意义；读的是本机安装包里的官方资源，走内存缓存，
  // 命中后几乎零成本，未命中也就几毫秒（一个 PNG 解码）
  const withIcons = apps.map((state) => (state.installed ? { ...state, icon: readAppIcon(state) } : state))

  return {
    platform: process.platform,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    phase,
    stale,
    apps: withIcons
  }
}

/**
 * 把「我们最后一次写入这个应用配置的时间」贴到探测结果上。
 *
 * 界面不能只看 `running`：重启之后进程照样在跑，只看它就会一直提示「重启后才生效」。
 * 真正要比的是 `lastWriteAt` 与 `runningSince` 的先后，见 shared/restart.ts。
 */
function withWriteTimes(states: LocalAppState[], userDataDir: string | undefined): LocalAppState[] {
  const writes = readAccessWrites(userDataDir)
  if (Object.keys(writes).length === 0) return states
  return states.map((state) => {
    const lastWriteAt = timeOf(writes[state.id])
    return lastWriteAt === undefined ? state : { ...state, lastWriteAt }
  })
}

/** 只读探测（完整）：重新查询系统清单，2–3 秒 */
export async function detectLocal(force = false, userDataDir?: string): Promise<LocalReport> {
  const startedAt = Date.now()
  const inventory = await queryWindowsInventory(force)
  return buildReport(inventory, userDataDir, startedAt, 'full')
}

/**
 * 首屏用的快速探测：不发任何系统查询，只吃上次的清单快照 + 本地路径 / 注册表。
 * 百毫秒级返回，先把能确定的画出来；清单过期时由调用方安排后台补一次 full。
 */
export async function detectLocalFast(userDataDir?: string): Promise<LocalReport> {
  const startedAt = Date.now()
  const { inventory, stale } = peekWindowsInventory()
  return buildReport(inventory, userDataDir, startedAt, 'fast', stale)
}
