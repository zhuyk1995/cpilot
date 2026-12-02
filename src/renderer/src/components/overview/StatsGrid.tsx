import type { DashboardData } from '@shared/api'
import { CREDIT_UNIT, formatCredits, formatInt, formatTokenCount } from '../../lib/format'
import { Card } from '../ui/Card'

/** 没有数据时的统一占位：不用 0，也不用窗口数据顶上 */
const NO_DATA = '—'

interface StatItem {
  label: string
  value: string
  unit?: string
  hint: string
  /** 占位项：数字用弱化色，避免看着像真实统计 */
  placeholder?: boolean
}

/**
 * 六格统计：今日 / 本月 / 累计 各两项，两行三列。数字与单位分开放，单位永远比数字小两档。
 *
 * 累计 Token 与累计请求数平台还没有接口（见 docs/08 §3.1），这里保持占位「—」，
 * 并在 hint 里说明原因——宁可不显示，也不能拿 30 天或 400 天窗口的数据冒充累计。
 */
export function StatsGrid({ data }: { data: DashboardData }) {
  const hasTotals = data.totalTokens !== undefined && data.totalRequests !== undefined

  const items: StatItem[] = [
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
      hint: '含输入、输出和缓存'
    },
    {
      label: '累计消耗',
      value: formatCredits(data.totalCost),
      unit: CREDIT_UNIT,
      hint: '按账户累计扣费统计'
    },
    {
      label: '累计 Token',
      value: hasTotals ? formatTokenCount(data.totalTokens ?? 0) : NO_DATA,
      hint: hasTotals ? '按账户累计统计' : '平台暂无累计口径接口',
      placeholder: !hasTotals
    },
    {
      label: '累计请求数',
      value: hasTotals ? formatInt(data.totalRequests ?? 0) : NO_DATA,
      hint: hasTotals ? '按账户累计统计' : '平台暂无累计口径接口',
      placeholder: !hasTotals
    }
  ]

  const cell = (item: StatItem, last: boolean) => (
    <div key={item.label} className={`min-w-0 px-4 py-4 first:pl-5 ${last ? 'pr-5' : ''}`}>
      <div className="truncate text-[12px] text-muted">{item.label}</div>
      <div className="mt-2 flex items-baseline gap-1">
        <span
          className={`text-[20px] font-semibold leading-none tracking-[-0.01em] tabular ${
            item.placeholder ? 'text-muted-2' : 'text-ink'
          }`}
        >
          {item.value}
        </span>
        {item.unit && (
          <span className="text-[11px] font-medium leading-none text-muted">{item.unit}</span>
        )}
      </div>
      <div className="mt-2 text-[11px] leading-[1.55] text-muted-2">{item.hint}</div>
    </div>
  )

  return (
    <Card>
      <div className="grid grid-cols-3 divide-x divide-line-soft">
        {items.slice(0, 3).map((item, index) => cell(item, index === 2))}
      </div>
      <div className="grid grid-cols-3 divide-x divide-line-soft border-t border-line-soft">
        {items.slice(3).map((item, index) => cell(item, index === 2))}
      </div>
    </Card>
  )
}
