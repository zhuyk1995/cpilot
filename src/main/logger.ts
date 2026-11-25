import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

let logDirectory = ''

export function initLogger(userDataDir: string): string {
  logDirectory = join(userDataDir, 'logs')
  return logDirectory
}

export function getLogDirectory(): string {
  return logDirectory
}

function stamp(): string {
  return new Date().toISOString().slice(0, 10)
}

function format(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/**
 * 主进程日志：开发时同步打终端，同时异步落盘（按天分文件）。
 * 落盘失败不影响业务流程，最多丢一行日志。
 */
export function log(scope: string, ...args: unknown[]): void {
  const line = `${new Date().toISOString()} [${scope}] ${args.map(format).join(' ')}\n`
  process.stdout.write(line)

  if (!logDirectory) return
  const file = join(logDirectory, `app-${stamp()}.log`)
  void mkdir(logDirectory, { recursive: true })
    .then(() => appendFile(file, line, 'utf8'))
    .catch(() => undefined)
}
