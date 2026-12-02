import type { DashboardData } from '@shared/api'
import { CREDIT_UNIT, formatCredits, formatInt, formatTokenCount } from '../../lib/format'
import { Card } from '../ui/Card'

/**
 * 四格统计：数字与单位分开放，单位永远比数字小两档，
 * 否则「0.28 积分」里的单位会和数字一样抢眼。
 */
export function StatsGrid({ data }: { data: DashboardData }) {
  const items = [
    {
      label: '今日消耗',
      value: formatCredits(data.todayCost),
      unit: CREDIT_UNIT,
      hint: `${formatInt(data.todayRequests)} 次请求`
    },
    {
      label: '本月消耗',
      value: formatCredits(data.monthCost),
      unit: CREDIT_UNIT,
      hint: `按日均估算 · 余额约可用 ${data.monthDaysLeft} 天`
    },
    {
      label: '今日 Token 用量',
      value: formatTokenCount(data.todayTokens),
      unit: '',
      hint: '含输入、输出和缓存'
    },
    {
      label: '累计消耗',
      value: formatCredits(data.totalCost),
      unit: CREDIT_UNIT,
      hint: '按账户累计扣费统计'
    }
  ]

  return (
    <Card className="grid grid-cols-4 divide-x divide-line-soft">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 px-4 py-4 first:pl-5 last:pr-5">
          <div className="truncate text-[12px] text-muted">{item.label}</div>
          <div className="mt-2 flex items-baseline gap-1 text-ink">
            <span className="text-[20px] font-semibold leading-none tracking-[-0.01em] tabular">
              {item.value}
            </span>
            {item.unit && (
              <span className="text-[11px] font-medium leading-none text-muted">{item.unit}</span>
            )}
          </div>
          <div className="mt-2 text-[11px] leading-[1.55] text-muted-2">{item.hint}</div>
        </div>
      ))}
    </Card>
  )
}
