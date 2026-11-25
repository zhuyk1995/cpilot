import type { UsageSnapshot } from '../../types'
import { CREDIT_UNIT, formatCredits, formatInt } from '../../lib/format'
import { Card } from '../ui/Card'

export function StatsGrid({ usage }: { usage: UsageSnapshot }) {
  const items = [
    {
      label: '今日消耗',
      value: `${formatCredits(usage.todayCost)} ${CREDIT_UNIT}`,
      hint: `${formatInt(usage.todayRequests)} 次请求`
    },
    {
      label: '本月消耗',
      value: `${formatCredits(usage.monthCost)} ${CREDIT_UNIT}`,
      hint: `按本月日均估算，\n余额约可用 ${usage.monthDaysLeft} 天`
    },
    {
      label: '今日 Token 用量',
      value: usage.todayTokens,
      hint: '含输入、输出和缓存'
    },
    {
      label: '累计消耗',
      value: `${formatCredits(usage.totalCost)} ${CREDIT_UNIT}`,
      hint: `${usage.totalTokens} · ${formatInt(usage.totalRequests)} 次请求`
    }
  ]

  return (
    <Card className="grid grid-cols-4 divide-x divide-line-soft">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 px-5 py-5">
          <div className="text-[13px] text-muted">{item.label}</div>
          <div className="mt-2 text-[26px] font-bold leading-none tracking-[-0.01em] text-ink tabular">
            {item.value}
          </div>
          <div className="mt-2.5 whitespace-pre-line text-[12px] leading-[1.6] text-muted-2">{item.hint}</div>
        </div>
      ))}
    </Card>
  )
}