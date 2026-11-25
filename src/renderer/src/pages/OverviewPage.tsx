import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { PageShell } from '../components/layout/PageShell'
import { AppCard } from '../components/overview/AppCard'
import { CostChart } from '../components/overview/CostChart'
import { ModelDistribution } from '../components/overview/ModelDistribution'
import { RequestTable } from '../components/overview/RequestTable'
import { StatsGrid } from '../components/overview/StatsGrid'
import { Segmented } from '../components/ui/Segmented'
import { BRAND } from '../brand'
import { dashboardApps, account, getMockOverview } from '../data/mock'
import { useLocalDetect } from '../lib/useLocalDetect'
import { useModelCatalog } from '../lib/useModelCatalog'
import { CREDIT_UNIT, formatCredits } from '../lib/format'
import type { AppFilter } from '../types'

function nowLabel(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

export function OverviewPage() {
  const [filter, setFilter] = useState<AppFilter>('all')
  const [updatedAt, setUpdatedAt] = useState('16:12')
  const { apps: localApps, loading: localLoading, redetect } = useLocalDetect()
  const catalog = useModelCatalog()
  const data = getMockOverview(filter, updatedAt)
  const [hiddenApps, setHiddenApps] = useState<string[]>([])

  // 停用的应用从概览移除（仍保留在侧边栏，可进入详情页重新启用）
  useEffect(() => {
    const api = window.cpilot?.prefs
    if (!api) return
    void api
      .read()
      .then((prefs) => setHiddenApps(prefs.disabled))
      .catch(() => setHiddenApps([]))
  }, [])

  const visibleApps = dashboardApps.filter((app) => !hiddenApps.includes(app.id))

  const handleRefresh = () => {
    const next = nowLabel()
    setUpdatedAt(next)
    console.log('[renderer] usage refreshed', { filter, updatedAt: next })
    redetect()
  }

  return (
    <PageShell>
      <h1 className="text-[30px] font-bold tracking-[-0.01em] text-ink">概览</h1>

      <div className="mt-5 grid grid-cols-2 gap-5">
        {visibleApps.map((app) => (
          <AppCard key={app.id} app={app} state={localApps?.[app.id]} loading={localLoading} />
        ))}
      </div>

      <section className="mt-9 flex items-end justify-between gap-6">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-2">
            {account.name} · {account.plan}
          </div>
          <div className="mt-2 text-[46px] font-bold leading-none tracking-[-0.02em] text-ink tabular">
            {formatCredits(data.usage.balance)}
            <span className="ml-2 text-[16px] font-medium text-muted">{CREDIT_UNIT}</span>
          </div>
          <div className="mt-2.5 text-[12.5px] text-muted">可用余额</div>
        </div>

        <div className="flex flex-col items-end gap-2.5 pb-1">
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: '全部' },
              { value: 'claude', label: 'Claude' },
              { value: 'chatgpt', label: 'ChatGPT' },
              { value: 'claude-code', label: 'Claude Code' }
            ]}
          />
          <button
            type="button"
            onClick={handleRefresh}
            className="flex items-center gap-1.5 text-[11.5px] text-muted-2 transition-colors hover:text-ink-2"
          >
            <RefreshCw size={12} strokeWidth={1.9} />
            更新于 {data.usage.updatedAt}
          </button>
        </div>
      </section>

      <div className="mt-6">
        <StatsGrid usage={data.usage} />
      </div>

      <p className="mt-5 text-[12px] leading-relaxed text-muted-2">
        按应用归因：调用带 {BRAND.product} 标记的计入对应应用，未标记的计入「直连」。个人账户只有一个积分池，筛选只影响归因，不影响扣费。
      </p>

      <div className="mt-6 grid grid-cols-[2fr_1fr] gap-5">
        <CostChart series={data.costSeries} total={data.costTotal} />
        <ModelDistribution models={data.models} catalog={catalog} />
      </div>

      <RequestTable requests={data.requests} filter={filter} catalog={catalog} />
    </PageShell>
  )
}