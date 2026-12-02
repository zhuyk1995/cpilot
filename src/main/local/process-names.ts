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

/** 目标声明的进程名里，只要有一个在跑就算在跑（大小写不敏感） */
export function matchRunning(processNames: string[], running: Set<string>): boolean {
  return processNames.some((name) => running.has(name.toLowerCase()))
}
