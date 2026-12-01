import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { LocalTargetId } from '../../shared/local'
import { writeFileAtomic } from './atomic.ts'
import { createBackup, recordCreatedFile, type BackupResult } from './backup.ts'
import { JsonConfigError, applyManagedEnv, readManagedEnv, sameOutsideObject } from './json.ts'
import { MANAGED_ENV_KEYS, TARGETS, type LocalTarget } from './targets.ts'
import { applyManagedToml, readManagedToml, sameOutsideSection, sectionsExcept } from './toml.ts'

export interface ApplyValues {
  baseUrl: string
  token: string
}

export interface DiffLine {
  kind: 'add' | 'del'
  text: string
}

export interface FileDiff {
  targetId: LocalTargetId
  path: string
  changed: boolean
  lines: DiffLine[]
}

export type ApplyErrorCode =
  | 'NO_TARGET'
  | 'NOT_CONFIGURABLE'
  | 'PARSE_FAILED'
  | 'VERIFY_FAILED'
  | 'IO_FAILED'

export interface ApplyFailure {
  code: ApplyErrorCode
  message: string
  targetId?: LocalTargetId
  /** 失败后是否已回滚到写入前状态 */
  restored?: boolean
}

export interface ApplyResult {
  ok: boolean
  diffs: FileDiff[]
  /** 本次产生的（或复用的）备份 id；创建新文件时为空 */
  backupId?: string
  failure?: ApplyFailure
}

/** 行级差异：裁掉相同的头尾，中间按删除/新增分组，供 UI 预览 */
export function diffLines(before: string, after: string): DiffLine[] {
  if (before === after) return []

  const oldLines = before.split(/\r?\n/)
  const newLines = after.split(/\r?\n/)

  let head = 0
  while (head < oldLines.length && head < newLines.length && oldLines[head] === newLines[head]) {
    head += 1
  }

  let oldTail = oldLines.length - 1
  let newTail = newLines.length - 1
  while (oldTail >= head && newTail >= head && oldLines[oldTail] === newLines[newTail]) {
    oldTail -= 1
    newTail -= 1
  }

  const lines: DiffLine[] = []
  for (let i = head; i <= oldTail; i += 1) lines.push({ kind: 'del', text: oldLines[i] })
  for (let i = head; i <= newTail; i += 1) lines.push({ kind: 'add', text: newLines[i] })
  return lines
}

function managedValues(values: ApplyValues): Record<string, string> {
  const [baseUrlKey, tokenKey] = MANAGED_ENV_KEYS
  return { [baseUrlKey]: values.baseUrl, [tokenKey]: values.token }
}

interface VerifyInput {
  path: string
  before: string
  created: boolean
  keys: Record<string, string>
  format: 'json' | 'toml'
  section?: string
}

/**
 * 回读校验：非空 → 受管键值一致 → 其余内容未被改动。
 *
 * 「其余内容」分两种判法：
 *   - 受管容器本已存在：要求受管段之外逐字节未变（严格）
 *   - 容器是新插入的（env 原先没有 / TOML 段原先没有）：必须补逗号或空行，
 *     这部分属于本次改动的结构性字符，改用语义校验——其他顶层键、其他段逐字节保留
 */
async function verifyWrite(input: VerifyInput): Promise<string | undefined> {
  const written = await readFile(input.path, 'utf8')
  if (!written.trim()) return '写入后文件为空'

  const keys = Object.keys(input.keys)
  let current: Record<string, string | undefined>
  try {
    current =
      input.format === 'toml'
        ? readManagedToml(written, keys, input.section)
        : readManagedEnv(written, keys)
  } catch {
    return '写入后文件无法解析'
  }

  for (const [key, expected] of Object.entries(input.keys)) {
    if (current[key] !== expected) return `受管键 ${key} 回读值与预期不一致`
  }

  if (input.created) return undefined

  if (input.format === 'toml') {
    if (input.before.includes(`[${input.section}]`)) {
      return sameOutsideSection(input.before, written, input.section)
        ? undefined
        : '受管段之外出现未预期改动'
    }
    for (const block of sectionsExcept(input.before, input.section ?? '')) {
      if (!written.includes(block)) return '其他配置段被意外修改'
    }
    return undefined
  }

  let beforeObj: Record<string, unknown>
  try {
    beforeObj = input.before.trim() ? (JSON.parse(input.before) as Record<string, unknown>) : {}
  } catch {
    return undefined
  }
  const afterObj = JSON.parse(written) as Record<string, unknown>

  if (input.before.includes('"env"')) {
    return sameOutsideObject(input.before, written) ? undefined : '受管段之外出现未预期改动'
  }

  for (const [key, value] of Object.entries(beforeObj)) {
    if (key === 'env') continue
    if (JSON.stringify(afterObj[key]) !== JSON.stringify(value)) return `顶层键 ${key} 被意外修改`
  }

  return undefined
}

async function rollback(input: {
  path: string
  created: boolean
  backup?: BackupResult
}): Promise<boolean> {
  try {
    if (input.created) {
      await unlink(input.path).catch(() => undefined)
      return true
    }
    if (!input.backup) return false
    const meta = JSON.parse(await readFile(join(input.backup.dir, 'meta.json'), 'utf8')) as {
      originalName: string
    }
    await copyFile(join(input.backup.dir, meta.originalName), input.path)
    return true
  } catch {
    return false
  }
}

/**
 * 接入编排：读 → 算 diff → 备份 → 原子写 → 回读校验 → 失败回滚。
 * 幂等：值未变化时不写盘、不产生新备份。
 */
export async function applyTargets(options: {
  userDataDir: string
  targetIds: LocalTargetId[]
  values: ApplyValues
  /** 测试注入用：默认取真实注册表，单测必须传影子目标，避免写真实配置（风险 R2） */
  targets?: LocalTarget[]
}): Promise<ApplyResult> {
  const registry = options.targets ?? TARGETS
  const diffs: FileDiff[] = []
  let backupId: string | undefined

  for (const targetId of options.targetIds) {
    const target = registry.find((item) => item.id === targetId)
    if (!target) {
      return { ok: false, diffs, failure: { code: 'NO_TARGET', message: `未知目标 ${targetId}` } }
    }

    const configPath = target.configFiles[0]
    if (!configPath) {
      return {
        ok: false,
        diffs,
        failure: {
          code: 'NOT_CONFIGURABLE',
          message: `${target.label} 尚未登记配置文件路径，无法接入`,
          targetId
        }
      }
    }

    const created = !existsSync(configPath)
    const before = created ? '' : await readFile(configPath, 'utf8')
    const keys = managedValues(options.values)

    let after: string
    try {
      after = target.configFormat === 'toml'
        ? applyManagedToml(before, keys, target.configSection)
        : applyManagedEnv(before, keys)
    } catch (error) {
      const message = error instanceof JsonConfigError ? error.message : String(error)
      return { ok: false, diffs, failure: { code: 'PARSE_FAILED', message, targetId } }
    }

    const changed = after !== before
    diffs.push({ targetId, path: configPath, changed, lines: diffLines(before, after) })
    if (!changed) continue

    let backup: BackupResult | undefined
    try {
      if (!created) {
        backup = await createBackup({
          userDataDir: options.userDataDir,
          targetId,
          sourcePath: configPath,
          managedKeys: keys
        })
        backupId = backup.backupId
      }

      await mkdir(dirname(configPath), { recursive: true })
      await writeFileAtomic(configPath, after)

      if (created) await recordCreatedFile({ userDataDir: options.userDataDir, targetId, sourcePath: configPath })

      const problem = await verifyWrite({
        path: configPath,
        before,
        created,
        keys,
        format: target.configFormat,
        section: target.configSection
      })

      if (problem) {
        const restored = await rollback({ path: configPath, created, backup })
        return {
          ok: false,
          diffs,
          backupId,
          failure: { code: 'VERIFY_FAILED', message: problem, targetId, restored }
        }
      }
    } catch (error) {
      const restored = await rollback({ path: configPath, created, backup })
      return {
        ok: false,
        diffs,
        backupId,
        failure: { code: 'IO_FAILED', message: String(error), targetId, restored }
      }
    }
  }

  return { ok: true, diffs, backupId }
}
