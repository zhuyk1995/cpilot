import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomic } from './atomic.ts'

/**
 * 我们最后一次改写各应用接入配置的时间（`<userDataDir>/local-access-writes.json`）。
 *
 * 为什么需要：详情页原来只要「应用在跑」就提示「配置改动要重启后才会生效」，
 * 用户点了「重启应用」、新进程起来了，这条提示还在——因为判断依据是进程存在，
 * 而不是「配置是不是比这次运行更新」。有了写入时间，就能拿它和进程启动时间比：
 * 写入早于启动 = 应用已经读过这份配置，不必再提示。
 *
 * 只记我们自己的写入：应用自己也会重写配置文件（Claude 桌面端退出时就会），
 * 拿文件 mtime 当依据会把「应用自己写的」误判成「用户改的」，从而一直提示重启。
 */
export type AccessWrites = Record<string, string>

const FILE_NAME = 'local-access-writes.json'

export function accessWritesPath(userDataDir: string): string {
  return join(userDataDir, FILE_NAME)
}

/** 读不到、读坏、字段不是时间戳：一律当没记过，不影响探测 */
export function readAccessWrites(userDataDir: string | undefined): AccessWrites {
  if (!userDataDir) return {}
  let raw: string
  try {
    raw = readFileSync(accessWritesPath(userDataDir), 'utf8')
  } catch {
    return {}
  }
  try {
    const parsed = JSON.parse(raw) as { apps?: unknown }
    if (!parsed.apps || typeof parsed.apps !== 'object') return {}
    const writes: AccessWrites = {}
    for (const [targetId, at] of Object.entries(parsed.apps as Record<string, unknown>)) {
      if (!targetId || typeof at !== 'string' || !at.trim()) continue
      if (!Number.isFinite(Date.parse(at))) continue
      writes[targetId] = at
    }
    return writes
  } catch {
    return {}
  }
}

/** 写成功后调用；写不进去只是丢了重启提示，绝不因此让写入失败 */
export async function recordAccessWrite(
  userDataDir: string,
  targetId: string,
  at: string
): Promise<void> {
  const writes = { ...readAccessWrites(userDataDir), [targetId]: at }
  try {
    await writeFileAtomic(
      accessWritesPath(userDataDir),
      `${JSON.stringify({ version: 1, apps: writes }, null, 2)}\n`
    )
  } catch {
    // 同上：加速信息，失败不抛
  }
}

/** 应用被卸载：记录没有意义了，留着只会让下次重装后误提示重启 */
export async function forgetAccessWrite(userDataDir: string, targetId: string): Promise<void> {
  const writes = readAccessWrites(userDataDir)
  if (!(targetId in writes)) return
  delete writes[targetId]
  try {
    await writeFileAtomic(
      accessWritesPath(userDataDir),
      `${JSON.stringify({ version: 1, apps: writes }, null, 2)}\n`
    )
  } catch {
    // 同上
  }
}
