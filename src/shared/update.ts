/**
 * 检查更新：主进程与渲染进程共享的纯类型 + 版本比较。
 *
 * 版本号有两种形态，必须都能比：
 *   - 发布版：`0.1.5` / `v0.1.5`（Gitee Release 的 tag）
 *   - 开发快照：`0.1.0-dev.202611260937.b75d920`（scripts/ci-version.mjs 产出）
 *
 * 规则按 semver：先比 core（缺位补 0），再比预发布标识；带预发布的永远小于同 core 的正式版，
 * 因此「dev 快照 → 正式版」会被正确识别为升级。
 */

import type { ErrorCode } from './errors'

export interface UpdateAsset {
  name: string
  url: string
  /** 字节数；Gitee 不返回时为 0 */
  size: number
  /** 从文件名推断；无法判定时为空，表示通用资源 */
  platform?: 'win32' | 'darwin' | 'linux'
  /**
   * 期望的 sha256（十六进制）。清单与安装包分两条连接取回，只校验长度挡不住篡改。
   * 注意：当客户端把下载地址从旧源改写到国内源时，旧清单里的摘要描述的是另一个包，
   * 会被丢弃并降级为「按响应长度校验」；所以发版务必用一致的 --base-url 生成清单。
   */
  sha256?: string
}

export interface UpdateRelease {
  /** 规范化版本号（去掉 v 前缀），用于比较与展示 */
  version: string
  /** Release 原始 tag，跳转与排查用 */
  tag: string
  title: string
  notes: string
  /** ISO-8601；缺失时为空串 */
  publishedAt: string
  /** Release 页面地址 */
  pageUrl: string
  assets: UpdateAsset[]
}

export type UpdateErrorCode = ErrorCode

export interface UpdateCheckResult {
  ok: boolean
  code?: UpdateErrorCode
  /** 给人看的说明，不参与逻辑分支 */
  message?: string
  /** 本机当前版本 */
  current: string
  checkedAt: number
  release?: UpdateRelease
  hasUpdate: boolean
  /** 当前平台/架构可用的安装包 */
  asset?: UpdateAsset
}

export interface DownloadProgress {
  version: string
  received: number
  total: number
  percent: number
  phase: 'downloading' | 'verifying' | 'ready' | 'failed'
  /** phase 为 failed 时的统一错误码 */
  code?: ErrorCode
  message?: string
}

export interface DownloadResult {
  ok: boolean
  path?: string
  message?: string
  code?: UpdateErrorCode
  /** 技术细节（状态码、校验结果），只进日志，界面不渲染 */
  detail?: string
}

export interface InstallResult {
  ok: boolean
  code?: ErrorCode
  message?: string
  /** 技术细节，只进日志 */
  detail?: string
}

export interface ParsedVersion {
  core: number[]
  pre: string[]
}

/** 解析版本号；无法解析时返回 null（宁可不提示，也不误导用户） */
export function parseVersion(input: string): ParsedVersion | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim().replace(/^[vV]/, '')
  if (!trimmed) return null
  // 构建元数据（+sha）不参与比较
  const withoutBuild = trimmed.split('+')[0]
  const dash = withoutBuild.indexOf('-')
  const corePart = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash)
  const prePart = dash === -1 ? '' : withoutBuild.slice(dash + 1)

  const core = corePart.split('.').map((piece) => Number(piece))
  if (core.length === 0 || core.some((value) => !Number.isFinite(value) || value < 0)) return null

  const pre = prePart ? prePart.split('.').filter((piece) => piece.length > 0) : []
  return { core, pre }
}

/** 数字标识按数值比，字符串标识按字典序比；数字小于字符串（semver 规定） */
function compareIdentifier(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a)
  const bNumeric = /^\d+$/.test(b)
  if (aNumeric && bNumeric) return Number(a) - Number(b)
  if (aNumeric) return -1
  if (bNumeric) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** a > b 返回 1，a < b 返回 -1，相等返回 0；任一无法解析时按字符串比较兜底 */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) {
    return a === b ? 0 : a > b ? 1 : -1
  }

  const length = Math.max(left.core.length, right.core.length)
  for (let index = 0; index < length; index += 1) {
    const diff = (left.core[index] ?? 0) - (right.core[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }

  // core 相同：无预发布标识的更新（1.0.0 > 1.0.0-rc.1）
  if (left.pre.length === 0 && right.pre.length === 0) return 0
  if (left.pre.length === 0) return 1
  if (right.pre.length === 0) return -1

  const preLength = Math.max(left.pre.length, right.pre.length)
  for (let index = 0; index < preLength; index += 1) {
    const l = left.pre[index]
    const r = right.pre[index]
    if (l === undefined) return -1
    if (r === undefined) return 1
    const diff = compareIdentifier(l, r)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

/** candidate 是否比 current 新；任一版本号解析不出来时一律不报升级（避免误弹提示） */
export function isNewerVersion(candidate: string, current: string): boolean {
  if (!parseVersion(candidate) || !parseVersion(current)) return false
  return compareVersions(candidate, current) > 0
}
