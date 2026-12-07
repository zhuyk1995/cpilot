/**
 * 剩余时间估算。
 *
 * 放在 shared 而不是 renderer/lib/format：这段逻辑全是边界判断（速度为 0、
 * 总量未知、超过一小时、秒数跳动），必须能单测；渲染层的 format.ts 带 DOM 依赖。
 *
 * 设计取舍：
 *   - 算不出来就返回空串，界面不显示——比写「约 0 秒」诚实
 *   - 60 秒内向上取整到 5 秒：进度每 200ms 推一次，逐秒变化会让等待更焦虑
 *   - 超过 1 小时统一说「约 1 小时以上」，这种量级的精度没有意义
 */
export function formatEta(received: number, total: number, bytesPerSecond: number): string {
  if (!Number.isFinite(total) || total <= 0) return ''
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return ''
  const remaining = total - received
  if (remaining <= 0) return ''

  const seconds = remaining / bytesPerSecond
  if (seconds >= 3600) return '约 1 小时以上'
  if (seconds < 60) return `约 ${Math.max(5, Math.ceil(seconds / 5) * 5)} 秒`

  const minutes = Math.ceil(seconds / 60)
  return minutes >= 60 ? '约 1 小时以上' : `约 ${minutes} 分钟`
}
