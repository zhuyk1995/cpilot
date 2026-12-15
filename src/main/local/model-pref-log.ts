/**
 * 模型偏好与写入结果的本地记录（jsonl）。
 *
 * 为什么现在做：偏好 → 模型的映射是本期的核心判断，出错时用户只会说
 * 「模型不存在」；没有本地记录就无从判断是没解析出候选、还是写了但被应用忽略。
 * 与 install-log 一样先落本地，将来有上报通道只需把 readModelPrefLog 的结果发出去。
 *
 * 为什么是 jsonl：低频事件，追加写最省事；坏一行只丢一条。
 * 记录什么：时间 / 事件 / 目标 / 偏好 / 模型 id / 错误码。不记路径、不记账号、不记密钥。
 */

import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export type ModelPrefEvent =
  | 'exposed'
  | 'chosen'
  | 'skipped'
  | 'write_ok'
  | 'write_failed'
  | 'no_candidate'

export interface ModelPrefLogEntry {
  /** ISO 时间 */
  at: string
  event: ModelPrefEvent
  /** 应用 id */
  target?: string
  /** 当时的偏好 */
  preference?: string
  /** 实际写入 / 尝试写入的模型 id */
  model?: string
  /** 统一错误码（失败时） */
  code?: string
}

const FILE_NAME = 'model-pref-log.jsonl'
/** 只留最近这些条：一台机器长期使用也就几十条 */
const MAX_ENTRIES = 200

export function modelPrefLogPath(userDataDir: string): string {
  return join(userDataDir, FILE_NAME)
}

/** 追加一条：失败静默（日志是旁路，不能反过来阻断写入） */
export async function appendModelPrefLog(
  userDataDir: string,
  entry: ModelPrefLogEntry
): Promise<void> {
  try {
    await mkdir(userDataDir, { recursive: true })
    await appendFile(modelPrefLogPath(userDataDir), `${JSON.stringify(entry)}\n`, 'utf8')
  } catch {
    // 静默失败：磁盘满、权限不足都不该让用户看到「写入成功但记日志失败」
  }
}

/** 读最近 N 条（倒序，最新的在前）：本地排障与诊断包用 */
export async function readModelPrefLog(
  userDataDir: string,
  limit = MAX_ENTRIES
): Promise<ModelPrefLogEntry[]> {
  try {
    const raw = await readFile(modelPrefLogPath(userDataDir), 'utf8')
    const lines = raw.split('\n').filter((line) => line.trim())
    const entries: ModelPrefLogEntry[] = []
    // 从末尾往前读，坏行直接跳过（追加写可能留下半行）
    for (let index = lines.length - 1; index >= 0 && entries.length < limit; index -= 1) {
      const line = lines[index]
      if (!line) continue
      try {
        const parsed = JSON.parse(line) as Partial<ModelPrefLogEntry>
        if (typeof parsed.at !== 'string' || typeof parsed.event !== 'string') continue
        entries.push({
          at: parsed.at,
          event: parsed.event as ModelPrefEvent,
          ...(typeof parsed.target === 'string' ? { target: parsed.target } : {}),
          ...(typeof parsed.preference === 'string' ? { preference: parsed.preference } : {}),
          ...(typeof parsed.model === 'string' ? { model: parsed.model } : {}),
          ...(typeof parsed.code === 'string' ? { code: parsed.code } : {})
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
