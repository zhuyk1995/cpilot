import type { DashboardData } from '@shared/api'
import { CREDIT_UNIT, formatCredits, formatInt, formatTokenCount } from '../../lib/format'
import { Card } from '../ui/Card'

interface StatItem {
  label: string
  value: string
  unit?: string
  hint: string
}

/**
 * 统计卡：平台返回什么就展示什么，没有的指标直接不占位。
 *
 * 今日/本月/累计消耗 + 今日 Token 是稳定有的，排一行四格；
 * 累计 Token 与累计请求数要等平台补 `/consumer/usage/total`（见 docs/08 §3.1），
 * 接口就绪后自动变成两行三列，不需要改这里——
 * 之前用「—」占位的做法去掉了：没数据就不显示，别让用户看见一排空指标。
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
    ...(hasTotals
      ? [
          {
            label: '累计 Token',
            value: formatTokenCount(data.totalTokens ?? 0),
            hint: '按账户累计统计'
          },
          {
            label: '累计请求数',
            value: formatInt(data.totalRequests ?? 0),
            hint: '按账户累计统计'
          }
        ]
      : [])
  ]

  /** 4 项一行四列；6 项两行三列（列数是静态 class，Tailwind 才扫得到） */
  const columns = items.length > 4 ? 3 : 4
  const gridClass = columns === 3 ? 'grid-cols-3' : 'grid-cols-4'
  const rows = Array.from({ length: Math.ceil(items.length / columns) }, (_, index) =>
    items.slice(index * columns, index * columns + columns)
  )

  return (
    <Card>
      {rows.map((row, rowIndex) => (
        <div
          key={rowIndex}
          className={`grid ${gridClass} divide-x divide-line-soft ${
            rowIndex > 0 ? 'border-t border-line-soft' : ''
          }`}
        >
          {row.map((item, index) => (
            <div
              key={item.label}
              className={`min-w-0 px-4 py-4 first:pl-5 ${index === row.length - 1 ? 'pr-5' : ''}`}
            >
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
        </div>
      ))}
    </Card>
  )
}
