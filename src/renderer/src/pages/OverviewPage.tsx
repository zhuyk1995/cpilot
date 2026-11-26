import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { PageShell } from '../components/layout/PageShell'
import { AppCard } from '../components/overview/AppCard'
import { CostChart } from '../components/overview/CostChart'
import { ModelDistribution } from '../components/overview/ModelDistribution'
import { RequestTable } from '../components/overview/RequestTable'
import { StatsGrid } from '../components/overview/StatsGrid'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Segmented } from '../components/ui/Segmented'
import { BRAND } from '../brand'
import { dashboardApps, getMockOverview } from '../data/mock'
import { formatClock } from '../lib/format'
import { useDashboard } from '../lib/useDashboard'
import { useLocalDetect } from '../lib/useLocalDetect'
import { useProfile } from '../lib/useProfile'
import { useModelCatalog } from '../lib/useModelCatalog'
import type { AppFilter } from '../types'

/** 加载骨架：保持与真实内容一致的版式，避免数据回来时整页跳动 */
function LoadingSkeleton() {
  const block = 'animate-pulse rounded bg-[#EFEAE1]'

  return (
    <div className="mt-6 space-y-6">
      <div className="grid grid-cols-4 divide-x divide-line-soft rounded-card border border-line bg-card">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="px-5 py-5">
            <div className={`${block} h-3 w-16`} />
            <div className={`${block} mt-3 h-6 w-28`} />
            <div className={`${block} mt-3 h-2.5 w-20`} />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-[2fr_1fr] gap-5">
        <div className="rounded-card border border-line bg-card px-5 py-5">
          <div className={`${block} h-3.5 w-24`} />
          <div className={`${block} mt-5 h-[200px] w-full`} />
        </div>
        <div className="rounded-card border border-line bg-card px-5 py-5">
          <div className={`${block} h-3.5 w-24`} />
          <div className="mt-6 space-y-4">
            {[0, 1, 2].map((index) => (
              <div key={index}>
                <div className={`${block} h-3 w-32`} />
                <div className={`${block} mt-2 h-1.5 w-full`} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function Placeholder({
  title,
  description,
  actionLabel,
  onAction
}: {
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <Card className="mt-6 flex flex-col items-start gap-3 px-6 py-7">
      <div className="text-[14px] font-semibold text-ink">{title}</div>
      <div className="max-w-[560px] text-[12px] leading-relaxed text-muted">{description}</div>
      {actionLabel && onAction && (
        <Button variant="outline" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </Card>
  )
}

export function OverviewPage() {
  const navigate = useNavigate()
  const [filter, setFilter] = useState<AppFilter>('all')
  const { apps: localApps, loading: localLoading, redetect } = useLocalDetect()
  const catalog = useModelCatalog()
  const { state, refresh } = useDashboard(filter === 'all' ? undefined : filter)
  const [hiddenApps, setHiddenApps] = useState<string[]>([])
  const { profile } = useProfile()

  useEffect(() => {
    const api = window.cpilot?.prefs
    if (!api) return
    void api
      .read()
      .then((prefs) => setHiddenApps(prefs.disabled))
      .catch(() => setHiddenApps([]))
  }, [])

  const visibleApps = dashboardApps.filter((app) => !hiddenApps.includes(app.id))

  // 预览模式（浏览器直接打开）用 mock；真实环境只认接口返回，不拿假数据顶
  const data =
    state.status === 'ready'
      ? state.data
      : state.status === 'preview'
        ? getMockOverview(filter)
        : null

  const handleRefresh = (): void => {
    redetect()
    refresh()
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
          {[profile?.name, profile?.plan].filter(Boolean).length > 0 && (
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-2">
              {[profile?.name, profile?.plan].filter(Boolean).join(' · ')}
            </div>
          )}
          <div className="mt-2 text-[44px] font-bold leading-none tracking-[-0.02em] text-ink tabular">
            {data
              ? data.balance.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2
                })
              : '—'}
            <span className="ml-2 text-[16px] font-medium text-muted">积分</span>
          </div>
          <div className="mt-2.5 text-[12px] text-muted">可用余额</div>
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
            className="flex items-center gap-1.5 text-[11px] text-muted-2 transition-colors hover:text-ink-2"
          >
            <RefreshCw size={12} strokeWidth={1.9} />
            {data ? `更新于 ${formatClock(data.updatedAt)}` : '刷新'}
          </button>
        </div>
      </section>

      {state.status === 'loading' && <LoadingSkeleton />}

      {state.status === 'unauthenticated' && (
        <Placeholder
          title="登录后查看余额与用量"
          description={`${state.message}。余额、消耗与请求明细都需要平台账号令牌；应用接入本身不需要登录。`}
          actionLabel="去登录"
          onAction={() => navigate('/login')}
        />
      )}

      {state.status === 'error' && (
        <Placeholder
          title="数据加载失败"
          description={`${state.message}${state.code ? `（${state.code}）` : ''}`}
          actionLabel="重试"
          onAction={refresh}
        />
      )}

      {data && (
        <>
          <div className="mt-6">
            <StatsGrid data={data} />
          </div>

          <p className="mt-5 text-[12px] leading-relaxed text-muted-2">
            按应用归因：调用带 {BRAND.product}{' '}
            标记的计入对应应用，未标记的计入「直连」。个人账户只有一个积分池，筛选只影响归因，不影响扣费。
          </p>

          <div className="mt-6 grid grid-cols-[2fr_1fr] gap-5">
            <CostChart series={data.costSeries} total={data.costTotal} />
            <ModelDistribution models={data.models} catalog={catalog} />
          </div>

          <RequestTable requests={data.requests} filter={filter} catalog={catalog} />
        </>
      )}
    </PageShell>
  )
}
