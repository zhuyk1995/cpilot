/**
 * 安装结果本地记录（jsonl）。
 *
 * 为什么现在做：优化书里「安装成功率」是当前最该有数据的指标，但平台侧上报
 * 接口还没就绪。先落本地，等接口好了只需把 readInstallLog 的结果发出去，
 * 采集口径不用重写。
 *
 * 为什么是 jsonl 而不是 json：
 *   安装是低频事件（一台机器几次），追加写最省事；json 要读-改-写，
 *   中途崩溃会把整个文件写坏。jsonl 坏一行只丢一条。
 *
 * 记录什么：只记定位所需的五个字段 + 时间。不记路径、不记账号、不记密钥。
 */

import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface InstallLogEntry {
  /** ISO 时间 */
  at: string
  /** 应用 id */
  app: string
  /** 走到哪一步：download / verify / install / done / error */
  phase: string
  /** ok / failed */
  result: 'ok' | 'failed'
  /** 统一错误码（失败时） */
  code?: string
  /** 安装包大小（字节），用于分析「大包失败率是否更高」 */
  bytes?: number
  /** 耗时毫秒：区分「下不下来」和「装不上」 */
  durationMs?: number
}

const FILE_NAME = 'install-log.jsonl'
/** 只留最近这些条：一台机器长期使用也就几十条，多了没有分析价值还占空间 */
const MAX_ENTRIES = 200

export function installLogPath(userDataDir: string): string {
  return join(userDataDir, FILE_NAME)
}

/** 追加一条：失败不影响安装流程（日志是旁路，不能反过来阻断主流程） */
export async function appendInstallLog(
  userDataDir: string,
  entry: InstallLogEntry
): Promise<void> {
  try {
    await mkdir(userDataDir, { recursive: true })
    await appendFile(installLogPath(userDataDir), `${JSON.stringify(entry)}\n`, 'utf8')
  } catch {
    // 静默失败：磁盘满、权限不足都不该让用户看到「安装成功但记日志失败」
  }
}

/** 读最近 N 条（倒序，最新的在前）：给将来的上报与本地排障用 */
export async function readInstallLog(
  userDataDir: string,
  limit = MAX_ENTRIES
): Promise<InstallLogEntry[]> {
  try {
    const raw = await readFile(installLogPath(userDataDir), 'utf8')
    const lines = raw.split('\n').filter((line) => line.trim())
    const entries: InstallLogEntry[] = []
    // 从末尾往前读，坏行直接跳过（追加写可能留下半行）
    for (let index = lines.length - 1; index >= 0 && entries.length < limit; index -= 1) {
      const line = lines[index]
      if (!line) continue
      try {
        const parsed = JSON.parse(line) as Partial<InstallLogEntry>
        if (typeof parsed.at !== 'string' || typeof parsed.app !== 'string') continue
        entries.push({
          at: parsed.at,
          app: parsed.app,
          phase: typeof parsed.phase === 'string' ? parsed.phase : 'unknown',
          result: parsed.result === 'ok' ? 'ok' : 'failed',
          ...(typeof parsed.code === 'string' ? { code: parsed.code } : {}),
          ...(typeof parsed.bytes === 'number' ? { bytes: parsed.bytes } : {}),
          ...(typeof parsed.durationMs === 'number' ? { durationMs: parsed.durationMs } : {})
        })
      } catch {
        // 坏行跳过
      }
    }
    return entries
  } catch {
    return []
  }
}

/** 成功率：没有记录时返回 undefined（不显示「0%」这种吓人的结论） */
export function successRate(entries: InstallLogEntry[]): number | undefined {
  if (entries.length === 0) return undefined
  const ok = entries.filter((entry) => entry.result === 'ok').length
  return ok / entries.length
}
