/**
 * 诊断包组装：把「排查一个安装/配置问题需要的东西」收成一个 zip。
 *
 * 收什么（以及为什么不收更多）：
 *   - 应用日志：唯一的时序证据，按天一个文件，最多取最近 7 个
 *   - 探测结果：装没装、什么版本、配置在哪个路径、有没有报错（不含配置内容）
 *   - 环境摘要：系统/版本/架构、设备编号、网关地址与模型名（密钥只留尾号）
 *   - 备份索引：哪个应用在什么时候被改过（不含备份正文，正文里有原配置）
 *
 * 明确不收：应用配置文件正文（可能含用户自己的密钥）、vault.bin、auth.bin、
 * 对话记录。这些即使脱敏也不该离开本机，需要时让用户自己发。
 */

import { existsSync } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { LocalReport, GatewaySettings, BackupSummary } from '../../shared/local'
import { createZip, type ZipEntry } from './zip.ts'
import { redact } from './redact.ts'
import { readModelPrefLog } from '../local/model-pref-log.ts'
export interface BundleInput {
  appVersion: string
  platform: string
  arch: string
  deviceId: string
  /** 用户目录，用于定位 logs/ 与 backups/ */
  userDataDir: string
  logDir: string
  report: LocalReport | null
  gateway: GatewaySettings | null
  backups: BackupSummary[]
  /** 额外的人写说明，比如「用户点了哪个按钮」 */
  note?: string
  now?: Date
}

export interface BundleResult {
  file: Buffer
  fileName: string
  /** 包内包含的文件清单，用于界面上「这次导出了什么」 */
  included: string[]
  /** 脱敏后仍疑似有敏感信息时给出提示（正常情况下应为空） */
  warnings: string[]
  bytes: number
}

/** 日志文件：按名倒序取最近 N 个，避免把几个月的日志全塞进去 */
async function collectLogs(logDir: string, limit = 7): Promise<ZipEntry[]> {
  if (!existsSync(logDir)) return []
  let names: string[] = []
  try {
    names = (await readdir(logDir)).filter((name) => name.endsWith('.log'))
  } catch {
    return []
  }
  names.sort().reverse()
  const picked = names.slice(0, limit)

  const entries: ZipEntry[] = []
  for (const name of picked) {
    try {
      const full = join(logDir, name)
      const info = await stat(full)
      // 单文件超过 5MB 的日志基本是死循环刷屏，截断末尾就够排查
      const raw = await readFile(full, 'utf8')
      const limit = 5 * 1024 * 1024
      const clipped = raw.length > limit
      const body = clipped ? raw.slice(-limit) : raw
      entries.push({
        path: `logs/${name}`,
        data: clipped
          ? `${redact(body)}\n\n[已截断] 原文件 ${info.size} 字节，只保留末尾 5MB\n`
          : redact(body)
      })
    } catch {
      // 单个文件读不到不影响整体
    }
  }
  return entries
}

function reportSummary(report: LocalReport | null): unknown {
  if (!report) return { available: false }
  return {
    platform: report.platform,
    scannedAt: report.scannedAt,
    durationMs: report.durationMs,
    phase: report.phase,
    stale: report.stale,
    apps: report.apps.map((app) => ({
      id: app.id,
      label: app.label,
      installed: app.installed,
      pending: app.pending,
      running: app.running,
      version: app.version,
      // 路径进包前会过 redact，用户名替换成 <user>
      binaryPath: app.binaryPath,
      configPath: app.configPath,
      configExists: app.configExists,
      connected: app.connected,
      keyFingerprint: app.keyFingerprint,
      error: app.error
    }))
  }
}

export async function buildDiagnosticsBundle(input: BundleInput): Promise<BundleResult> {
  const now = input.now ?? new Date()
  const stamp = (() => {
    const pad = (value: number): string => String(value).padStart(2, '0')
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
  })()
  const fileName = `onekit-diag-${stamp}.zip`

  const summary = {
    导出时间: now.toISOString(),
    版本: input.appVersion,
    系统: `${input.platform} ${input.arch}`,
    设备编号: input.deviceId,
    说明: input.note ?? '',
    网关: input.gateway
      ? {
          baseUrl: input.gateway.baseUrl,
          平台默认网关: input.gateway.platformBaseUrl ?? '',
          默认模型: input.gateway.model,
          有密钥: input.gateway.hasKey,
          密钥尾号: input.gateway.keyTail ?? ''
        }
      : null,
    备份: input.backups.map((item) => ({
      应用: item.targetId,
      时间: item.createdAt,
      原路径: item.sourcePath,
      接入时新建: Boolean(item.created)
    }))
  }

  const readme = [
    'Onekit 诊断包',
    '',
    '这个包用于排查安装或配置问题，包含：应用日志、本机应用探测结果、环境摘要、备份索引。',
    '不包含：应用配置文件正文、密钥明文、登录凭证、对话记录。',
    '',
    '已自动脱敏：密钥只保留首尾几位、邮箱与手机号打码、路径中的用户名替换为 <user>。',
    '发送前建议自己解压看一眼，确认没有不想给出去的内容。'
  ].join('\n')

  const entries: ZipEntry[] = [
    { path: 'README.txt', data: readme },
    { path: 'summary.json', data: `${JSON.stringify(summary, null, 2)}\n` },
    { path: 'report.json', data: `${JSON.stringify(reportSummary(input.report), null, 2)}\n` }
  ]

  const prefLog = await readModelPrefLog(input.userDataDir)
  if (prefLog.length > 0) {
    entries.push({
      path: 'model-pref-log.jsonl',
      data: `${prefLog.map((entry) => JSON.stringify(entry)).join('\n')}\n`
    })
  }
  const logs = await collectLogs(input.logDir)
  entries.push(...logs)

  // 统一过一遍脱敏：summary / report 里的路径也带用户名
  const redactedEntries = entries.map((entry) =>
    entry.data === undefined
      ? entry
      : { ...entry, data: redact(typeof entry.data === 'string' ? entry.data : entry.data.toString('utf8')) }
  )

  const file = createZip(redactedEntries, now)
  const warnings: string[] = []
  for (const entry of redactedEntries) {
    if (typeof entry.data !== 'string') continue
    for (const problem of assertNoSecretsLite(entry.data)) warnings.push(`${entry.path}: ${problem}`)
  }

  return {
    file,
    fileName,
    included: redactedEntries.map((entry) => entry.path),
    warnings,
    bytes: file.length
  }
}

/** bundle 内部用的轻量自检：只报「明显漏网」，不阻塞导出（用户可能就是要发日志） */
function assertNoSecretsLite(text: string): string[] {
  const problems: string[] = []
  if (/\bsk-[A-Za-z0-9_-]{20,}\b/.test(text)) problems.push('疑似完整密钥')
  if (/[A-Za-z]:[\\/]Users[\\/](?!<user>)[^\\/\s"']+/i.test(text)) problems.push('疑似真实用户名')
  return problems
}
