import type { DashboardData } from '@shared/api'
import { CREDIT_UNIT, formatCredits, formatInt, formatTokenCount } from '../../lib/format'
import { Card } from '../ui/Card'

export function StatsGrid({ data }: { data: DashboardData }) {
  const items = [
    {
      label: '今日消耗',
      value: `${formatCredits(data.todayCost)} ${CREDIT_UNIT}`,
      hint: `${formatInt(data.todayRequests)} 次请求`
    },
    {
      label: '本月消耗',
      value: `${formatCredits(data.monthCost)} ${CREDIT_UNIT}`,
      hint: `按本月日均估算，\n余额约可用 ${data.monthDaysLeft} 天`
    },
    {
      label: '今日 Token 用量',
      value: formatTokenCount(data.todayTokens),
      hint: '含输入、输出和缓存'
    },
    {
      label: '累计消耗',
      value: `${formatCredits(data.totalCost)} ${CREDIT_UNIT}`,
      hint: '按账户累计扣费统计'
    }
  ]

  return (
    <Card className="grid grid-cols-4 divide-x divide-line-soft">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 px-4 py-3.5">
          <div className="text-[12px] text-muted">{item.label}</div>
          <div className="mt-1.5 text-[20px] font-bold leading-none tracking-[-0.01em] text-ink tabular">
            {item.value}
          </div>
          <div className="mt-1.5 whitespace-pre-line text-[11px] leading-[1.5] text-muted-2">{item.hint}</div>
        </div>
      ))}
    </Card>
  )
}
