import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { LocalAppState } from '@shared/local'
import { PageShell } from '../components/layout/PageShell'
import { AppCard } from '../components/overview/AppCard'
import { CostChart } from '../components/overview/CostChart'
import { ModelDistribution } from '../components/overview/ModelDistribution'
import { StatsGrid } from '../components/overview/StatsGrid'
import { Segmented } from '../components/ui/Segmented'
import { BRAND } from '../brand'
import { dashboardApps, account, getMockOverview } from '../data/mock'
import { formatUSD } from '../lib/format'
import type { Scope } from '../types'

function nowLabel(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

export function OverviewPage() {
  const [scope, setScope] = useState<Scope>('account')
  const [updatedAt, setUpdatedAt] = useState('16:12')
  const [localApps, setLocalApps] = useState<Record<string, LocalAppState> | null>(null)
  const data = getMockOverview(scope, updatedAt)

  const runDetect = () => {
    const api = window.cpilot?.local
    if (!api) {
      setLocalApps({})
      return
    }
    api
      .detect()
      .then((report) => {
        setLocalApps(Object.fromEntries(report.apps.map((item) => [item.id, item])))
      })
      .catch((error: unknown) => {
        console.warn('[renderer] local detect failed', error)
        setLocalApps({})
      })
  }

  useEffect(() => {
    runDetect()
  }, [])

  const handleRefresh = () => {
    const next = nowLabel()
    setUpdatedAt(next)
    console.log('[renderer] usage refreshed', { scope, updatedAt: next })
    runDetect()
  }

  return (
    <PageShell>
      <h1 className="text-[30px] font-bold tracking-[-0.01em] text-ink">概览</h1>

      <div className="mt-5 grid grid-cols-2 gap-5">
        {dashboardApps.map((app) => (
          <AppCard key={app.id} app={app} state={localApps?.[app.id]} loading={localApps === null} />
        ))}
      </div>

      <section className="mt-9 flex items-end justify-between gap-6">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-2">
            {account.name} · {account.plan}
          </div>
          <div className="mt-2 text-[46px] font-bold leading-none tracking-[-0.02em] text-ink tabular">
            {formatUSD(data.usage.balance)}
          </div>
          <div className="mt-2.5 text-[12.5px] text-muted">账号余额</div>
        </div>

        <div className="flex flex-col items-end gap-2.5 pb-1">
          <Segmented
            value={scope}
            onChange={setScope}
            options={[
              { value: 'device', label: '此电脑' },
              { value: 'account', label: '整个账号' }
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
        整个账号：包括所有电脑上的 {BRAND.product} 专用密钥，以及您在平台官网创建的其他 API 密钥。
      </p>

      <div className="mt-6 grid grid-cols-[2fr_1fr] gap-5">
        <CostChart series={data.costSeries} total={data.costTotal} />
        <ModelDistribution models={data.models} />
      </div>
    </PageShell>
  )
}