/**
 * 保序 JSON 编辑：只在原文上做定点替换/插入，绝不 parse-再序列化。
 *
 * 为什么不能用 JSON.parse → 修改 → JSON.stringify：
 *   1) 键顺序会按对象插入顺序重排
 *   2) 缩进、空行、行尾注释位置全部丢失
 *   3) 用户手写的格式差异（4 空格/tab）会被统一成 2 空格
 * 这些都属于「受管段之外被改动」，是写盘协议明令禁止的。
 */

export class JsonConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'JsonConfigError'
  }
}

export interface Span {
  /** 指向容器起始字符（'{' / '['） */
  start: number
  /** 指向容器结束字符之后的位置 */
  end: number
}

interface Member {
  key: string
  keyStart: number
  valueStart: number
  valueEnd: number
}

interface Edit {
  start: number
  end: number
  text: string
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r'
}

/** i 指向开引号，返回字符串结束后的下标（跳过转义） */
function scanString(text: string, i: number): number {
  let j = i + 1
  while (j < text.length) {
    if (text[j] === '\\') {
      j += 2
      continue
    }
    if (text[j] === '"') return j + 1
    j += 1
  }
  throw new JsonConfigError('字符串未闭合')
}

/** 返回配对的右括号之后的位置 */
function matchPair(text: string, open: number, left: string, right: string): number {
  let depth = 0
  let i = open
  while (i < text.length) {
    const ch = text[i]
    if (ch === '"') {
      i = scanString(text, i)
      continue
    }
    if (ch === left) depth += 1
    else if (ch === right) {
      depth -= 1
      if (depth === 0) return i + 1
    }
    i += 1
  }
  throw new JsonConfigError('括号不配对')
}

/** 扫描一个值，返回其结束位置（不含尾随空白） */
function scanValue(text: string, i: number): number {
  const ch = text[i]
  if (ch === '"') return scanString(text, i)
  if (ch === '{') return matchPair(text, i, '{', '}')
  if (ch === '[') return matchPair(text, i, '[', ']')

  let j = i
  while (j < text.length && !isWhitespace(text[j]) && !',}]'.includes(text[j])) j += 1
  return j
}

/** 枚举对象容器内的一层成员 */
function listMembers(text: string, span: Span): Member[] {
  const members: Member[] = []
  const innerEnd = span.end - 1
  let i = span.start + 1

  while (i < innerEnd) {
    while (i < innerEnd && (isWhitespace(text[i]) || text[i] === ',')) i += 1
    if (i >= innerEnd || text[i] !== '"') break

    const keyEnd = scanString(text, i)
    const key = JSON.parse(text.slice(i, keyEnd)) as string

    let j = keyEnd
    while (j < innerEnd && isWhitespace(text[j])) j += 1
    if (text[j] !== ':') break
    j += 1
    while (j < innerEnd && isWhitespace(text[j])) j += 1

    const valueStart = j
    const valueEnd = scanValue(text, j)
    members.push({ key, keyStart: i, valueStart, valueEnd })
    i = valueEnd
  }

  return members
}

function applyEdits(content: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start)
  let out = content
  for (const edit of sorted) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  }
  return out
}

/** 行首缩进：取包含 index 的那一行开头的空白 */
function lineIndent(text: string, index: number, fallback: string): string {
  let start = index
  while (start > 0 && text[start - 1] !== '\n') start -= 1
  const indent = text.slice(start, index)
  return indent && /^[ \t]+$/.test(indent) ? indent : fallback
}

function rootSpan(text: string): Span {
  const start = text.search(/[^\s]/)
  if (start < 0 || text[start] !== '{') {
    throw new JsonConfigError('根节点不是 JSON 对象，拒绝处理')
  }
  return { start, end: matchPair(text, start, '{', '}') }
}

function findObjectValue(text: string, container: Span, key: string): Span | undefined {
  const member = listMembers(text, container).find((item) => item.key === key)
  if (!member) return undefined
  if (text[member.valueStart] !== '{') {
    throw new JsonConfigError(`${key} 存在但不是对象，拒绝覆盖`)
  }
  return { start: member.valueStart, end: member.valueEnd }
}

function buildObjectBody(entries: Array<[string, string]>, childIndent: string): string {
  return entries.map(([key, value]) => `${childIndent}${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(',\n')
}

/**
 * 把受管键写入指定对象（默认 env），其余内容保持不变。
 * 返回新的文件内容；不做任何磁盘操作。
 */
export function applyManagedEnv(
  content: string,
  values: Record<string, string>,
  objectKey = 'env'
): string {
  const entries = Object.entries(values)
  const trimmed = content.trim()

  if (!trimmed) {
    const indent = '  '
    const body = buildObjectBody(entries, indent + indent)
    return `{\n${indent}${JSON.stringify(objectKey)}: {\n${body}\n${indent}}\n}\n`
  }

  // 解析失败立刻中止：不做任何补救性猜测（写盘协议第 1 条）
  try {
    JSON.parse(content)
  } catch (error) {
    throw new JsonConfigError(`JSON 解析失败，拒绝写入：${(error as Error).message}`)
  }

  const root = rootSpan(content)
  const objectSpan = findObjectValue(content, root, objectKey)
  const rootMembers = listMembers(content, root)

  // 缩进风格跟随原文件；没有成员时退化为 2 空格
  const fallbackIndent = '  '
  const siblingIndent = rootMembers.length
    ? lineIndent(content, rootMembers[0].keyStart, fallbackIndent)
    : fallbackIndent
  const childIndent = `${siblingIndent}${fallbackIndent}`

  // 情况一：对象不存在 → 追加一个成员
  if (!objectSpan) {
    const body = buildObjectBody(entries, childIndent)
    const block = `${JSON.stringify(objectKey)}: {\n${body}\n${siblingIndent}}`

    if (rootMembers.length === 0) {
      return `{\n${siblingIndent}${block}\n}\n`
    }

    const last = rootMembers[rootMembers.length - 1]
    const insertAt = last.valueEnd
    const separator = content.slice(last.valueEnd, root.end - 1).includes(',') ? '' : ','
    return applyEdits(content, [
      { start: insertAt, end: insertAt, text: `${separator}\n${siblingIndent}${block}` }
    ])
  }

  // 情况二：对象存在 → 逐键替换或插入
  const existing = listMembers(content, objectSpan)
  const edits: Edit[] = []
  const toInsert: Array<[string, string]> = []

  for (const [key, value] of entries) {
    const member = existing.find((item) => item.key === key)
    if (member) {
      edits.push({
        start: member.valueStart,
        end: member.valueEnd,
        text: JSON.stringify(value)
      })
    } else {
      toInsert.push([key, value])
    }
  }

  if (toInsert.length > 0) {
    const objectIndent = lineIndent(content, objectSpan.start, siblingIndent)
    const itemIndent = `${objectIndent}${fallbackIndent}`
    const body = buildObjectBody(toInsert, itemIndent)

    if (existing.length === 0) {
      // 空对象：整体替换内容，保留原有大括号位置
      edits.push({
        start: objectSpan.start + 1,
        end: objectSpan.end - 1,
        text: `\n${body}\n${objectIndent}`
      })
    } else {
      const last = existing[existing.length - 1]
      const separator = content.slice(last.valueEnd, objectSpan.end - 1).includes(',') ? '' : ','
      edits.push({
        start: last.valueEnd,
        end: last.valueEnd,
        text: `${separator}\n${body}`
      })
    }
  }

  return edits.length > 0 ? applyEdits(content, edits) : content
}

/** 读取对象内的受管键现值，供 diff 展示与回读校验使用 */
export function readManagedEnv(
  content: string,
  keys: string[],
  objectKey = 'env'
): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {}
  for (const key of keys) result[key] = undefined

  const trimmed = content.trim()
  if (!trimmed) return result

  try {
    JSON.parse(content)
  } catch (error) {
    throw new JsonConfigError(`JSON 解析失败：${(error as Error).message}`)
  }

  const root = rootSpan(content)
  const objectSpan = findObjectValue(content, root, objectKey)
  if (!objectSpan) return result

  for (const member of listMembers(content, objectSpan)) {
    if (!keys.includes(member.key)) continue
    const raw = content.slice(member.valueStart, member.valueEnd)
    result[member.key] = raw.startsWith('"') ? (JSON.parse(raw) as string) : raw
  }

  return result
}

/**
 * 校验「受管对象之外逐字节未变」。
 * 做法：把两侧的受管对象整段挖掉再比较，能精确排除本次改动区间。
 */export function sameOutsideObject(
  before: string,
  after: string,
  objectKey = 'env'
): boolean {
  const strip = (text: string): string | undefined => {
    const trimmed = text.trim()
    if (!trimmed) return text
    try {
      const root = rootSpan(text)
      const span = findObjectValue(text, root, objectKey)
      if (!span) return text
      return text.slice(0, span.start) + '<env>' + text.slice(span.end)
    } catch {
      return undefined
    }
  }

  const left = strip(before)
  const right = strip(after)
  if (left === undefined || right === undefined) return false
  return left === right
}

/**
 * 写根层级的字符串键（如 Claude Code 的 `model`）。
 * 同样只做定点替换/插入，保留原有缩进、键序与空行。
 */
export function applyJsonString(content: string, key: string, value: string): string {
  const trimmed = content.trim()
  if (!trimmed) {
    return `{\n  ${JSON.stringify(key)}: ${JSON.stringify(value)}\n}\n`
  }

  try {
    JSON.parse(content)
  } catch (error) {
    throw new JsonConfigError(`JSON 解析失败，拒绝写入：${(error as Error).message}`)
  }

  const root = rootSpan(content)
  const members = listMembers(content, root)
  const existing = members.find((item) => item.key === key)

  if (existing) {
    return applyEdits(content, [
      { start: existing.valueStart, end: existing.valueEnd, text: JSON.stringify(value) }
    ])
  }

  const indent = members.length ? lineIndent(content, members[0].keyStart, '  ') : '  '
  if (members.length === 0) {
    return `{\n${indent}${JSON.stringify(key)}: ${JSON.stringify(value)}\n}\n`
  }

  const last = members[members.length - 1]
  const separator = content.slice(last.valueEnd, root.end - 1).includes(',') ? '' : ','
  return applyEdits(content, [
    {
      start: last.valueEnd,
      end: last.valueEnd,
      text: `${separator}\n${indent}${JSON.stringify(key)}: ${JSON.stringify(value)}`
    }
  ])
}

/** 读根层级的字符串键；不存在或不是字符串时返回 undefined（不做类型猜测） */
export function readJsonString(content: string, key: string): string | undefined {
  if (!content.trim()) return undefined

  try {
    JSON.parse(content)
  } catch {
    return undefined
  }

  const root = rootSpan(content)
  const member = listMembers(content, root).find((item) => item.key === key)
  if (!member) return undefined

  const raw = content.slice(member.valueStart, member.valueEnd)
  return raw.startsWith('"') ? (JSON.parse(raw) as string) : undefined
}
