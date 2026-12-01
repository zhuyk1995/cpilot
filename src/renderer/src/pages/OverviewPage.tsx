import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { PageShell } from '../components/layout/PageShell'
import { AppCard } from '../components/overview/AppCard'
import { CostChart } from '../components/overview/CostChart'
import { ModelDistribution } from '../components/overview/ModelDistribution'
import { RequestTable } from '../components/overview/RequestTable'
import { StatsGrid } from '../components/overview/StatsGrid'
import { Banner } from '../components/ui/Banner'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Segmented } from '../components/ui/Segmented'
import { dashboardApps, getMockOverview } from '../data/mock'
import { formatClock } from '../lib/format'
import { useDashboard } from '../lib/useDashboard'
import { useLocalDetect } from '../lib/useLocalDetect'
import { usePrefs } from '../lib/usePrefs'
import { applyToInstalledAgents, ensureProvisionedKey, pendingTargets } from '../lib/applyAll'
import { useProfile } from '../lib/useProfile'
import { useModelCatalog } from '../lib/useModelCatalog'
import type { AppFilter } from '../types'

/** 加载骨架：保持与真实内容一致的版式，避免数据回来时整页跳动 */
function LoadingSkeleton() {
  const block = 'animate-pulse rounded bg-[#EFEAE1]'

  return (
    <div className="mt-4 space-y-4">
      <div className="grid grid-cols-4 divide-x divide-line-soft rounded-card border border-line bg-card">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="px-4 py-4">
            <div className={`${block} h-3 w-16`} />
            <div className={`${block} mt-2.5 h-5 w-24`} />
            <div className={`${block} mt-2 h-2.5 w-20`} />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-[2fr_1fr] gap-4">
        <div className="rounded-card border border-line bg-card px-4 py-4">
          <div className={`${block} h-3.5 w-24`} />
          <div className={`${block} mt-4 h-[150px] w-full`} />
        </div>
        <div className="rounded-card border border-line bg-card px-4 py-4">
          <div className={`${block} h-3.5 w-24`} />
          <div className="mt-5 space-y-3">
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
    <Card className="mt-4 flex flex-col items-start gap-2.5 px-5 py-5">
      <div className="text-[13px] font-semibold text-ink">{title}</div>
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
  const { disabled: hiddenApps } = usePrefs()
  const { profile } = useProfile()

  const visibleApps = dashboardApps.filter((app) => !hiddenApps.includes(app.id))

  // 预览模式（浏览器直接打开）用 mock；真实环境只认接口返回，不拿假数据顶
  const data =
    state.status === 'ready'
      ? state.data
      : state.status === 'preview'
        ? getMockOverview(filter)
        : null

  /** 登录后自动补齐配置：每个会话只尝试一次，失败只提示不打断 */
  const [autoMessage, setAutoMessage] = useState('')

  // 主进程配完会回推（登录成功 / 安装完成 / 启动补齐），就地刷新接入状态
  useEffect(() => {
    const api = window.cpilot?.local
    if (!api?.onProvisioned) return
    return api.onProvisioned((result) => {
      if (result.okCount > 0) setAutoMessage(result.message)
      redetect(true)
    })
  }, [redetect])

  useEffect(() => {
    if (!localApps) return
    if (sessionStorage.getItem('cpilot:auto-applied')) return
    if (pendingTargets(localApps).length === 0) return

    sessionStorage.setItem('cpilot:auto-applied', '1')
    // 先补签主 Key（老会话 vault 可能为空），再写入各应用
    void ensureProvisionedKey()
      .then(() => applyToInstalledAgents())
      .then((result) => {
        // 配置还没下发时静默跳过，不给小白弹一条看不懂的提示
        if (result.total > 0) {
          setAutoMessage(result.message)
          redetect(true)
        }
      })
      .catch(() => undefined)
  }, [localApps, redetect])

  const handleRefresh = (): void => {
    redetect(true)
    refresh()
  }

  return (
    <PageShell>
      <div className="mx-auto w-full max-w-[1040px]">
        <h1 className="text-[22px] font-bold leading-tight tracking-[-0.01em] text-ink">概览</h1>

        {autoMessage && <Banner className="mt-3">{autoMessage}</Banner>}

        {/* 三张卡片一行铺满，不留 2+1 的空档 */}
        <div className="mt-4 grid grid-cols-3 gap-3">
          {visibleApps.map((app) => (
            <AppCard key={app.id} app={app} state={localApps?.[app.id]} loading={localLoading} />
          ))}
        </div>

        <section className="mt-6 flex items-end justify-between gap-6">
          <div>
            {profile?.name && <div className="text-[11px] text-muted-2">{profile.name}</div>}
            <div className="mt-1.5 text-[36px] font-bold leading-none tracking-[-0.02em] text-ink tabular">
              {data
                ? data.balance.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })
                : '—'}
              <span className="ml-1.5 text-[14px] font-medium text-muted">积分</span>
            </div>
            <div className="mt-1 text-[11px] text-muted">可用余额</div>
          </div>

          <div className="flex flex-col items-end gap-2 pb-1">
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
            description="登录后即可查看余额、消耗和请求明细。本机应用的安装与配置不需要登录也能完成。"
            actionLabel="去登录"
            onAction={() => navigate('/login')}
          />
        )}

        {state.status === 'error' && (
          <Placeholder
            title="数据加载失败"
            description="数据暂时没加载出来，请稍后重试。如果一直不行，把日志文件夹发给管理员即可。"
            actionLabel="重试"
            onAction={refresh}
          />
        )}

        {data && (
          <>
            <div className="mt-4">
              <StatsGrid data={data} />
            </div>

            <p className="mt-3 text-[11px] leading-relaxed text-muted-2">
              筛选只影响统计口径，不改变扣费。
            </p>

            <div className="mt-4 grid grid-cols-[2fr_1fr] gap-4">
              <CostChart series={data.costSeries} total={data.costTotal} />
              <ModelDistribution models={data.models} catalog={catalog} />
            </div>

            <RequestTable requests={data.requests} filter={filter} catalog={catalog} />
          </>
        )}
      </div>
    </PageShell>
  )
}
