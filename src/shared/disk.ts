/**
 * 磁盘空间预检。
 *
 * 为什么需要：安装包下载完才发现磁盘不够，用户白等十几分钟（138MB 的包在
 * 5MB/s 下也要半分钟，2GB 级更久）。开始前拦一次，成本几百毫秒。
 *
 * 两个必须写对的点：
 *   1. `sizeHint` 是给人看的字符串（「约 138MB」），要能解析成字节；
 *      解析不出来就当「未知」，不做拦截——宁可放过也不要因为解析失败误伤。
 *   2. 阈值不能只按下包体算：解压、临时文件、安装器自身都要空间。
 *      按 3 倍估，且给一个 500MB 保底，避免小包算出「需要 30MB」这种没有意义的结论。
 */

/** 「约 138MB」/「1.9 GB」/「156 MB」→ 字节数；认不出返回 undefined */
export function parseSizeHint(hint?: string): number | undefined {
  if (!hint) return undefined
  // 全角数字与全角空格在中文文案里很常见，先归一
  const normalized = hint.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/\s+/g, '')
  const match = normalized.match(/([\d.]+)(B|KB|MB|GB|TB)/i)
  if (!match) return undefined

  const value = Number.parseFloat(match[1] ?? '')
  if (!Number.isFinite(value) || value <= 0) return undefined

  const unit = (match[2] ?? '').toUpperCase()
  const factor: Record<string, number> = {
    B: 1,
    KB: 1024,
    MB: 1024 ** 2,
    GB: 1024 ** 3,
    TB: 1024 ** 4
  }
  return Math.round(value * (factor[unit] ?? 1))
}

/** 保底预留：安装器解压 + 临时文件 + 系统余量 */
const RESERVE_BYTES = 500 * 1024 * 1024
/** 解压后通常是包体的 2~3 倍 */
const EXPANSION_FACTOR = 3

/**
 * 需要多少可用空间。
 * 包体未知时给保底值：不知道多大，但至少要留得住一个正常安装。
 */
export function requiredBytes(sizeHint?: string): number {
  const parsed = parseSizeHint(sizeHint)
  if (!parsed) return RESERVE_BYTES
  return Math.max(parsed * EXPANSION_FACTOR, RESERVE_BYTES)
}

export interface DiskCheck {
  ok: boolean
  /** 需要多少（字节），用于文案 */
  required: number
  /** 当前可用（字节）；拿不到时为 undefined */
  available?: number
  /** 包体大小未知，结论是按保底值给的 */
  estimated: boolean
}

/**
 * 判断是否够用。
 * `available` 为 undefined（statfs 失败）时一律放行：预检是优化，不是闸门，
 * 不能因为它自己出错就拦住用户安装。
 */
export function evaluateDisk(available: number | undefined, sizeHint?: string): DiskCheck {
  const required = requiredBytes(sizeHint)
  const estimated = parseSizeHint(sizeHint) === undefined
  if (available === undefined || !Number.isFinite(available)) {
    return { ok: true, required, estimated }
  }
  return { ok: available >= required, required, available, estimated }
}

/** 文案用的 GB 数：一位小数，够表达量级 */
export function formatGB(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`
}
