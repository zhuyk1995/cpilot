/**
 * 进程名匹配的纯函数：从 tasklist 输出里取出进程名、判断目标是否在跑。
 *
 * 单独拆出来是为了可测——`process.ts` 依赖 electron（重启要调 shell），
 * 在 node 里导不进来；而这里只做字符串处理，单测能直接覆盖各种 tasklist 输出形态。
 */

/**
 * 解析 `tasklist /NH /FO CSV` 的输出，返回小写、去掉 `.exe` 的进程名集合。
 *
 * 输出形如：
 *   "System Idle Process","0","Services","0","8 K"
 *   "DSH Desktop","1234","Console","1","120,000 K"
 * 第一行在部分系统上是表头（Image Name / 映像名称），靠「第二列是 PID 数字」过滤。
 */
export function parseTasklistCsv(output: string): Set<string> {
  const names = new Set<string>()
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const cells = trimmed.split('","')
    if (cells.length < 2) continue
    const name = cells[0].replace(/^"/, '').trim()
    const pid = cells[1].replace(/"/g, '').trim()
    if (!name || !/^\d+$/.test(pid)) continue
    names.add(name.toLowerCase().replace(/\.exe$/, ''))
  }
  return names
}

/**
 * 解析 macOS 的 `ps -axo comm=` 输出，返回小写进程名集合。
 *
 * mac 上 comm 是完整可执行路径，例如：
 *   /Applications/Claude.app/Contents/MacOS/Claude
 *   /Applications/ChatGPT.app/Contents/MacOS/ChatGPT
 *   /Applications/AIGC Studio.app/Contents/MacOS/AIGC Studio
 * 取最后一段即可；带空格的 helper 进程（`Claude Helper`）不影响精确匹配。
 */
export function parsePsComm(output: string): Set<string> {
  const names = new Set<string>()
  for (const line of output.split(/\r?\n/)) {
    const path = line.trim()
    if (!path) continue
    const base = path.split('/').pop() ?? ''
    // 少数情况下 ps 会带 " (deleted)" 之类的后缀，去掉再比
    const clean = base.replace(/\s+\([^)]*\)$/, '').trim()
    if (!clean) continue
    names.add(clean.toLowerCase())
  }
  return names
}

/** 目标声明的进程名里，只要有一个在跑就算在跑（大小写不敏感） */
export function matchRunning(processNames: string[], running: Set<string>): boolean {
  return processNames.some((name) => running.has(name.toLowerCase()))
}

/** 进程快照：在跑的名字 + 各自最早一次启动的毫秒时间戳 */
export interface ProcessSnapshot {
  names: Set<string>
  /** 拿不到启动时间（权限不足等）的名字不会出现在这里，但仍在 `names` 里 */
  starts: Map<string, number>
}

/**
 * 解析 `名称|毫秒时间戳` 的进程表（Windows 走 PowerShell）。
 *
 * 为什么要启动时间：只判断「进程在不在」无法回答「这次运行读到新配置了吗」——
 * 用户点完重启、新进程起来了，旧提示还挂着。有了启动时间，就能拿它和
 * 我们写配置的时间比：写入早于启动，说明这个实例已经读过新配置。
 *
 * 同名多个进程（Electron 的主进程 + 各种 helper）取**最早**的那个：
 * 那是这次运行真正的起点，helper 总是后起的。
 *
 * 时间戳缺失的行（提权进程读不到 StartTime）仍然算「在跑」，只是没有时间：
 * 丢掉它会让界面把一个正在运行的应用报成未运行。
 */
export function parseProcessSnapshot(output: string): ProcessSnapshot {
  const names = new Set<string>()
  const starts = new Map<string, number>()
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const at = trimmed.lastIndexOf('|')
    if (at <= 0) continue
    const name = trimmed.slice(0, at).trim().toLowerCase()
    if (!name) continue
    names.add(name)
    const raw = trimmed.slice(at + 1).trim()
    if (!/^\d+$/.test(raw)) continue
    const ms = Number(raw)
    if (!Number.isFinite(ms) || ms <= 0) continue
    const known = starts.get(name)
    if (known === undefined || ms < known) starts.set(name, ms)
  }
  return { names, starts }
}

/**
 * 解析 macOS `ps -axo comm=,etimes=`：`/path/to/Binary  1234`（已运行秒数）。
 *
 * 用 etimes 而不是 lstart：lstart 是本地化文本（`Mon Dec 15 13:56:35 2026`），
 * 在非英文 locale 下解析会失败；已运行秒数只跟当前时钟做减法，与时区无关。
 */
export function parsePsElapsed(output: string, now: number): ProcessSnapshot {
  const names = new Set<string>()
  const starts = new Map<string, number>()
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const gap = trimmed.lastIndexOf(' ')
    if (gap <= 0) continue
    const base = (trimmed.slice(0, gap).trim().split('/').pop() ?? '')
      .replace(/\s+\([^)]*\)$/, '')
      .trim()
      .toLowerCase()
    if (!base) continue
    names.add(base)
    const seconds = Number(trimmed.slice(gap + 1).trim())
    if (!Number.isFinite(seconds) || seconds < 0) continue
    const ms = now - Math.round(seconds * 1000)
    const known = starts.get(base)
    if (known === undefined || ms < known) starts.set(base, ms)
  }
  return { names, starts }
}

/** 目标声明的进程名里最早的那个启动时间；一个都没在跑时返回 undefined */
export function targetStartTime(
  processNames: string[],
  starts: Map<string, number>
): number | undefined {
  let earliest: number | undefined
  for (const name of processNames) {
    const ms = starts.get(name.toLowerCase())
    if (ms === undefined) continue
    if (earliest === undefined || ms < earliest) earliest = ms
  }
  return earliest
}
