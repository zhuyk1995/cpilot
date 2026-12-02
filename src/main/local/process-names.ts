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
