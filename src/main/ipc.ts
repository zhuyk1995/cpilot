/**
 * IPC 收口。
 *
 * 所有 `ipcMain.handle` 必须走 `handle()`，两个作用：
 *   1. 返回前统一过 `withErrorCopy`：失败结果只带映射后的文案与 retryable，
 *      原始 code 写日志，不往界面送；
 *   2. 处理器抛异常时转成标准失败结构，避免 Electron 把堆栈原样甩到渲染层。
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { normalizeErrorCode, withErrorCopy } from '../shared/errors.ts'

type Logger = (line: string) => void

/** eslint 不在此项目里，any[] 是为了让各处理器保留自己的参数类型 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type IpcHandler = (event: IpcMainInvokeEvent, ...args: any[]) => unknown

export type IpcRegistrar = (channel: string, handler: IpcHandler) => void

/**
 * @param logger 主进程日志函数；只记录「通道 + 原始 code + 技术细节」
 */
export function createIpcRegistrar(logger: Logger): IpcRegistrar {
  return function handle(channel, handler) {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      try {
        const result = await handler(event, ...args)
        logRawCode(channel, result)
        return withErrorCopy(result)
      } catch (error) {
        const raw = (error ?? {}) as { code?: unknown; message?: unknown }
        const rawCode = typeof raw.code === 'string' ? raw.code : undefined
        const detail = error instanceof Error ? error.message : String(error)
        const code = normalizeErrorCode(rawCode)
        logger(`[ipc] ${channel} threw code=${rawCode ?? '-'} ${detail}`)
        return withErrorCopy({ ok: false, code, detail })
      }
    })
  }

  /** 原始 code / 技术细节只在这里出现；统一码与它不同才记一行，避免刷屏 */
  function logRawCode(channel: string, result: unknown): void {
    if (!result || typeof result !== 'object') return
    const record = result as Record<string, unknown>
    if (record.ok !== false) return
    const raw = typeof record.code === 'string' ? record.code : undefined
    const canonical = normalizeErrorCode(raw)
    const detail = typeof record.detail === 'string' ? ` ${record.detail}` : ''
    if (raw && (raw !== canonical || detail)) {
      logger(`[ipc] ${channel} code=${raw ?? '-'} -> ${canonical}${detail}`)
    }
  }
}
