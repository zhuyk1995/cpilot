/**
 * TOML 行级编辑：只动目标行，注释、空行、键序逐字节保留。
 *
 * 禁止「parse → 改对象 → 重新序列化」：那会丢掉全部注释与键序（风险 R3）。
 * 因此这里按行做外科手术：定位段 → 段内定位键行 → 只替换 `=` 右侧的值。
 */

export class TomlConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TomlConfigError'
  }
}

interface Document {
  lines: string[]
  eol: string
  trailingNewline: boolean
}

const SECTION_HEADER = /^\s*\[\s*([^\]]+?)\s*\]\s*(#.*)?$/
const KEY_LINE = /^(\s*)([A-Za-z0-9_.-]+)(\s*=\s*)(.*)$/

function parseDocument(content: string): Document {
  const eol = content.includes('\r\n') ? '\r\n' : '\n'
  const trailingNewline = content.endsWith('\n')
  const normalized = content.replace(/\r\n/g, '\n')
  const lines = normalized.length > 0 ? normalized.split('\n') : []
  if (trailingNewline && lines.length > 0) lines.pop()
  return { lines, eol, trailingNewline }
}

function renderDocument(doc: Document): string {
  const body = doc.lines.join(doc.eol)
  return doc.trailingNewline ? `${body}${doc.eol}` : body
}

interface SectionRange {
  /** 段头所在行 */
  header: number
  /** 段内容起始行（段头下一行） */
  start: number
  /** 段内容结束行（不含） */
  end: number
}

export function findSection(lines: string[], section: string): SectionRange | undefined {
  for (let i = 0; i < lines.length; i += 1) {
    const match = SECTION_HEADER.exec(lines[i])
    if (!match) continue
    if (match[1].trim() !== section) continue

    let end = lines.length
    for (let j = i + 1; j < lines.length; j += 1) {
      if (SECTION_HEADER.test(lines[j])) {
        end = j
        break
      }
    }
    return { header: i, start: i + 1, end }
  }
  return undefined
}

/** 找出值部分的内联注释起点（引号内的 # 不算注释） */
function inlineCommentIndex(valuePart: string): number {
  let quote: '"' | "'" | null = null
  for (let i = 0; i < valuePart.length; i += 1) {
    const ch = valuePart[i]
    if (quote) {
      if (ch === '\\' && quote === '"') {
        i += 1
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(valuePart[i - 1]))) {
      return i
    }
  }
  return -1
}

function quoteTomlValue(value: string): string {
  // JSON 的转义是 TOML basic string 的子集，可直接复用
  return JSON.stringify(value)
}

/** 值 token 在 `= ` 右侧的结束位置（不含尾随空白与注释） */
function valueTokenEnd(rest: string): number {
  const trimmed = rest.trimStart()
  const offset = rest.length - trimmed.length
  if (trimmed.length === 0) return offset

  const first = trimmed[0]
  if (first === '"' || first === "'") {
    let i = 1
    while (i < trimmed.length) {
      if (first === '"' && trimmed[i] === '\\') {
        i += 2
        continue
      }
      if (trimmed[i] === first) return offset + i + 1
      i += 1
    }
    return offset + trimmed.length
  }

  let i = 0
  while (i < trimmed.length && !/\s/.test(trimmed[i]) && trimmed[i] !== '#') i += 1
  return offset + i
}

function replaceValue(line: string, value: string): string {
  const match = KEY_LINE.exec(line)
  if (!match) throw new TomlConfigError('目标行不是合法的键值行')

  const [, indent, key, eq, rest] = match
  const commentAt = inlineCommentIndex(rest)
  const tokenEnd = valueTokenEnd(rest)

  // 值与注释之间的空白，以及注释本身，都原样保留
  const gap = commentAt >= 0 ? rest.slice(tokenEnd, commentAt) : rest.slice(tokenEnd)
  const comment = commentAt >= 0 ? rest.slice(commentAt) : ''

  return `${indent}${key}${eq}${quoteTomlValue(value)}${gap}${comment}`
}

function findKeyLine(lines: string[], range: SectionRange, key: string): number | undefined {
  for (let i = range.start; i < range.end; i += 1) {
    const match = KEY_LINE.exec(lines[i])
    if (match && match[2] === key) return i
  }
  return undefined
}

/** 段内最后一个非空行之后的位置，用于追加新键 */
function appendPosition(lines: string[], range: SectionRange): number {
  let position = range.start
  for (let i = range.start; i < range.end; i += 1) {
    if (lines[i].trim() !== '') position = i + 1
  }
  return position
}

/**
 * 把受管键写入指定段（默认 `shell_environment_policy.set`），其余行保持不变。
 */
export function applyManagedToml(
  content: string,
  values: Record<string, string>,
  section = 'shell_environment_policy.set'
): string {
  const doc = parseDocument(content)
  const range = findSection(doc.lines, section)

  if (!range) {
    // 段不存在：追加段头与内容，保留原文件结尾样式
    if (doc.lines.length > 0 && doc.lines[doc.lines.length - 1].trim() !== '') {
      doc.lines.push('')
    }
    doc.lines.push(`[${section}]`)
    for (const [key, value] of Object.entries(values)) {
      doc.lines.push(`${key} = ${quoteTomlValue(value)}`)
    }
    doc.trailingNewline = true
    return renderDocument(doc)
  }

  for (const [key, value] of Object.entries(values)) {
    const keyLine = findKeyLine(doc.lines, range, key)
    if (keyLine !== undefined) {
      doc.lines[keyLine] = replaceValue(doc.lines[keyLine], value)
    }
  }

  const missing = Object.entries(values).filter(
    ([key]) => findKeyLine(doc.lines, range, key) === undefined
  )
  if (missing.length > 0) {
    const position = appendPosition(doc.lines, range)
    const inserted = missing.map(([key, value]) => `${key} = ${quoteTomlValue(value)}`)
    doc.lines.splice(position, 0, ...inserted)
  }

  return renderDocument(doc)
}

/** 读回段内受管键现值，供 diff 与回读校验使用 */
export function readManagedToml(
  content: string,
  keys: string[],
  section = 'shell_environment_policy.set'
): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {}
  for (const key of keys) result[key] = undefined

  const doc = parseDocument(content)
  const range = findSection(doc.lines, section)
  if (!range) return result

  for (const key of keys) {
    const line = findKeyLine(doc.lines, range, key)
    if (line === undefined) continue
    const match = KEY_LINE.exec(doc.lines[line])
    if (!match) continue

    const rest = match[4]
    const commentAt = inlineCommentIndex(rest)
    const raw = (commentAt >= 0 ? rest.slice(0, commentAt) : rest).trim()
    result[key] = raw.startsWith('"') ? (JSON.parse(raw) as string) : raw
  }

  return result
}

/** 取出除指定段之外的所有段文本块，用于校验「其他段未被改动」 */
export function sectionsExcept(content: string, exclude: string): string[] {
  const doc = parseDocument(content)
  const blocks: string[] = []
  let current: string[] | undefined
  let currentName: string | undefined

  const flush = (): void => {
    if (!current || currentName === exclude) return
    const block = current.join('\n').trimEnd()
    if (block.trim() !== '') blocks.push(block)
  }

  for (const line of doc.lines) {
    const match = SECTION_HEADER.exec(line)
    if (match) {
      flush()
      current = [line]
      currentName = match[1].trim()
      continue
    }
    if (current) current.push(line)
  }
  flush()

  return blocks
}

/** 校验「目标段之外逐字节未变」 */
export function sameOutsideSection(
  before: string,
  after: string,
  section = 'shell_environment_policy.set'
): boolean {
  const strip = (content: string): string | undefined => {
    const doc = parseDocument(content)
    const range = findSection(doc.lines, section)
    if (!range) return content
    const head = doc.lines.slice(0, range.start)
    const tail = doc.lines.slice(range.end)
    return [...head, '<section>', ...tail].join('\n')
  }

  const left = strip(before)
  const right = strip(after)
  if (left === undefined || right === undefined) return false
  return left === right
}

/** 顶部（第一个段头之前）键的插入位置：最后一个非空行之后 */
function topLevelInsertIndex(lines: string[]): { end: number; position: number } {
  const firstSection = lines.findIndex((line) => SECTION_HEADER.test(line))
  const end = firstSection === -1 ? lines.length : firstSection
  let position = 0
  for (let i = 0; i < end; i += 1) {
    if (lines[i].trim() !== '') position = i + 1
  }
  return { end, position }
}

/** 写顶部键（如 Codex 的 `model`）；顶部键必须位于所有段头之前 */
export function applyTomlTopLevel(content: string, key: string, value: string): string {
  const doc = parseDocument(content)
  const { end, position } = topLevelInsertIndex(doc.lines)

  for (let i = 0; i < end; i += 1) {
    const match = KEY_LINE.exec(doc.lines[i])
    if (match && match[2] === key) {
      doc.lines[i] = replaceValue(doc.lines[i], value)
      return renderDocument(doc)
    }
  }

  const line = `${key} = ${quoteTomlValue(value)}`
  doc.lines.splice(position, 0, line)
  return renderDocument(doc)
}

/** 读顶部键；不存在时返回 undefined */
export function readTomlTopLevel(content: string, key: string): string | undefined {
  const doc = parseDocument(content)
  const { end } = topLevelInsertIndex(doc.lines)

  for (let i = 0; i < end; i += 1) {
    const match = KEY_LINE.exec(doc.lines[i])
    if (!match || match[2] !== key) continue

    const rest = match[4]
    const commentAt = inlineCommentIndex(rest)
    const raw = (commentAt >= 0 ? rest.slice(0, commentAt) : rest).trim()
    return raw.startsWith('"') ? (JSON.parse(raw) as string) : raw
  }
  return undefined
}
