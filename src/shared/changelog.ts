/**
 * 更新日志（CHANGELOG.md）的解析与匹配。
 *
 * 为什么把 markdown 当唯一来源：
 *   - 出包脚本（scripts/make-update-manifest.mjs）要拿它填 latest.json 的 notes；
 *   - 应用里「更新日志」「本次更新内容」也要显示同一份内容。
 * 两处读同一个文件，就不会出现「发布说明」和「应用内说明」各写一套、互相打架。
 *
 * 约定格式（## 开头，字段用 · 分隔，最后一段是标题，可省略）：
 *   ## 0.1.0 · 2026-12-02 · 外观主题
 *   - 新增「外观」设置：跟随系统 / 浅色 / 深色
 *   - ...
 *
 * 文件内的顺序就是发布时间倒序：**第一条永远是最新一次发布**，
 * 出包脚本直接取第一条，应用里也按这个顺序展示。
 */

export interface ChangelogEntry {
  /** 版本号（去掉 v 前缀）。开发快照可以只写主线版本，如 0.1.0 */
  version: string
  /** YYYY-MM-DD；没写时为空串 */
  date: string
  /** 一句话标题，用于列表里区分同版本的多次发布 */
  title: string
  /** 多行说明，保留换行（弹窗用 whitespace-pre-wrap 展示） */
  notes: string
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const FIELD_SEPARATOR = /[·|｜]/

function parseHeading(header: string): { version: string; date: string; title: string } | null {
  const fields = header
    .split(FIELD_SEPARATOR)
    .map((field) => field.trim())
    .filter((field) => field.length > 0)
  if (fields.length === 0) return null

  const version = fields[0].replace(/^[vV]/, '')
  if (!version) return null

  const rest = fields.slice(1)
  const hasDate = rest.length > 0 && DATE_PATTERN.test(rest[0])
  return {
    version,
    date: hasDate ? rest[0] : '',
    title: (hasDate ? rest.slice(1) : rest).join(' · ')
  }
}

/** 去掉首尾空行、去掉 HTML 注释，其余原样保留（含 - 列表符号与缩进） */
function cleanBody(lines: string[]): string {
  const kept = lines
    .join('\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
  while (kept.length > 0 && kept[0].trim() === '') kept.shift()
  while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop()
  return kept.join('\n')
}

export function parseChangelog(markdown: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')

  let header: string | null = null
  let body: string[] = []

  const flush = (): void => {
    if (header === null) return
    const parsed = parseHeading(header)
    if (parsed) entries.push({ ...parsed, notes: cleanBody(body) })
    header = null
    body = []
  }

  for (const line of lines) {
    const heading = line.match(/^##\s+(.+?)\s*$/)
    if (heading) {
      flush()
      header = heading[1]
      continue
    }
    // 文档大标题与说明段落不属于任何条目
    if (line.startsWith('# ')) continue
    if (header !== null) body.push(line)
  }
  flush()

  return entries
}

/** 去掉预发布后缀：0.1.0-dev.202612020900.abc1234 → 0.1.0 */
export function baseVersion(version: string): string {
  const trimmed = version.trim().replace(/^[vV]/, '')
  const cut = trimmed.search(/[-+]/)
  return cut === -1 ? trimmed : trimmed.slice(0, cut)
}

/**
 * 找出版本对应的说明：先精确匹配（构建号完全相同），
 * 再按主线版本匹配（CHANGELOG 里通常只写 0.1.0，实际版本是 0.1.0-dev.xxx）。
 */
export function findEntryForVersion(
  entries: ChangelogEntry[],
  version: string
): ChangelogEntry | undefined {
  const target = version.trim().replace(/^[vV]/, '')
  if (!target) return undefined

  const exact = entries.find((entry) => entry.version.toLowerCase() === target.toLowerCase())
  if (exact) return exact

  // 其次找「只写主线版本」的条目：它描述的是这一整条主线，比另一构建号的专属说明更合适
  const base = baseVersion(target)
  const byBaseOnly = entries.find(
    (entry) => entry.version.toLowerCase() === base.toLowerCase()
  )
  if (byBaseOnly) return byBaseOnly

  // 最后退回同一主线的任意条目
  return entries.find((entry) => baseVersion(entry.version) === base)
}

/**
 * 是否要弹「本次更新内容」。
 *
 * - 没有记录过上次版本：只有在本机已有使用痕迹（登录过）时才算「升级上来的老用户」；
 *   全新安装不弹，避免刚装完就说「本次更新」。
 * - 版本没变：不弹。
 * - 其余情况（含降级重装）：弹一次，内容就是当前这份构建的说明。
 */
export function shouldAnnounceWhatsNew(input: {
  previous?: string
  current: string
  hasPriorInstall: boolean
}): boolean {
  if (!input.current) return false
  if (!input.previous) return input.hasPriorInstall
  return input.previous !== input.current
}
