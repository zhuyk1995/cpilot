/**
 * 界面侧的错误文案入口。
 *
 * 只认 `code`，不看 `message`：主进程传来的 message 可能含技术细节，
 * 统一按共享映射表重新取一句人话，保证同一个错误在哪个页面都一个说法。
 */

import { errorCopy, isRetryable, type ErrorCode } from '@shared/errors'

export interface FailureLike {
  ok?: boolean
  code?: string | null
}

/** 失败结果 → 人话；没有 code 时落到「操作没有成功」 */
export function failureText(result?: FailureLike | null): string {
  return errorCopy(result?.code).text
}

/** 这条失败能不能直接再点一次重试 */
export function canRetry(result?: FailureLike | null): boolean {
  return isRetryable(result?.code)
}

/** 归一后的错误码，用于日志或埋点 */
export function failureCode(result?: FailureLike | null): ErrorCode {
  return errorCopy(result?.code).code
}

/** 成功结果优先用主进程给的说明，失败一律走映射表 */
export function outcomeText(
  result: FailureLike & { message?: string },
  successFallback: string
): string {
  return result.ok === false ? failureText(result) : (result.message ?? successFallback)
}
