import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { PageBody } from '../components/layout/PageBody'
import { PageShell } from '../components/layout/PageShell'
import { AppCard } from '../components/overview/AppCard'
import { CostChart } from '../components/overview/CostChart'
import { ModelDistribution } from '../components/overview/ModelDistribution'
import { RequestTable } from '../components/overview/RequestTable'
import { SetupChecklist } from '../components/overview/SetupChecklist'
import { StatsGrid } from '../components/overview/StatsGrid'
import { Banner } from '../components/ui/Banner'
import { Button, TextButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Segmented } from '../components/ui/Segmented'
import { dashboardApps, getMockOverview } from '../data/mock'
import { appLabel, FALLBACK_FILTER_IDS } from '../lib/app-label'
import { CREDIT_UNIT, formatClock } from '../lib/format'
import { useDashboard } from '../lib/useDashboard'
import { useLocalDetect } from '../lib/useLocalDetect'
import { notifyPrefsChanged, usePrefs } from '../lib/usePrefs'
import { useProfile } from '../lib/useProfile'
import { WRITABLE_MODEL_TARGETS } from '@shared/model-preset'
import type { LocalTargetId } from '@shared/local'

/** 时间在 N 天以内：没有时间戳一律当作「不在窗口内」 */
function withinDays(at: string | undefined, days: number): boolean {
  if (!at) return false
  const time = new Date(at).getTime()
  if (!Number.isFinite(time)) return false
  return Date.now() - time < days * 24 * 60 * 60 * 1000
}

/** 接口不支持 groupBy=app 时的兜底：保持最早支持的那三个 */
const FALLBACK_FILTERS = FALLBACK_FILTER_IDS.map((id) => ({ value: id, label: appLabel(id) }))

/** 加载骨架：保持与真实内容一致的版式，避免数据回来时整页跳动 */
function LoadingSkeleton() {
  const block = 'animate-pulse rounded bg-skeleton'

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
      <div className="max-w-[560px] text-[13px] leading-[1.75] text-muted">{description}</div>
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
  const [filter, setFilter] = useState<string>('all')
  const { apps: localApps, loading: localLoading, redetect } = useLocalDetect()
  const { state, refresh } = useDashboard(filter === 'all' ? undefined : filter)
  const { disabled: hiddenApps, modelPreference, modelPreferencePromptDismissedAt } = usePrefs()
  const { profile } = useProfile()

  /**
   * 「还没选默认模型」提示条：只有装了会消费模型的应用才有意义，
   * 用户点过「不用了」的 90 天内不再提。
   */
  const writableInstalledCount = WRITABLE_MODEL_TARGETS.filter(
    (id) => localApps?.[id]?.installed
  ).length
  const needsPreference =
    !modelPreference &&
    !withinDays(modelPreferencePromptDismissedAt, 90) &&
    writableInstalledCount > 0

  const handleDismissPreference = (): void => {
    void window.onekit?.prefs
      ?.dismissModelPreferencePrompt()
      .then(() => notifyPrefsChanged())
      .catch(() => undefined)
  }

  const visibleApps = dashboardApps.filter((app) => !hiddenApps.includes(app.id))

  /** 首次设置清单只看「已安装」的应用；未安装的走卡片上的「安装」入口 */
  const checklistApps = Object.entries(localApps ?? {}).map(([id, appState]) => ({
    id,
    installed: appState.installed,
    connected: Boolean(appState.connected),
    // AIGC Studio 在应用内自己设置，Onekit 不代写配置
    selfManaged: id === 'aigc-studio',
    disabled: hiddenApps.includes(id)
  }))

  // 预览模式（浏览器直接打开）用 mock；真实环境只认接口返回，不拿假数据顶
  const data =
    state.status === 'ready'
      ? state.data
      : state.status === 'preview'
        ? getMockOverview(filter)
        : null

  /**
   * 筛选项来自接口的按应用归因（groupBy=app），不再写死。
   * 平台加了新应用、或某个应用还没产生调用，界面都能自动对上；
   * 接口不支持这项分组时，退回最早支持的那三个，行为与之前一致。
   */
  const filterOptions = (() => {
    const fromApi = data?.sources ?? []
    const items =
      fromApi.length > 0
        ? fromApi.map((item) => ({ value: item.value, label: appLabel(item.value) || item.label }))
        : FALLBACK_FILTERS

    const withAll = [{ value: 'all', label: '全部' }, ...items]
    // 当前选中的应用如果不在新列表里（数据刷新后消失），补一条，避免控件显示为未选中
    if (filter === 'all' || withAll.some((item) => item.value === filter)) return withAll
    return [...withAll, { value: filter, label: appLabel(filter) }]
  })()

  const filterLabel =
    filter === 'all' ? '全部应用' : (filterOptions.find((item) => item.value === filter)?.label ?? filter)

  /** 登录后自动补齐配置：每个会话只尝试一次，失败只提示不打断 */
  const [autoMessage, setAutoMessage] = useState('')

  // 主进程配完会回推（登录成功 / 安装完成 / 启动补齐），就地刷新接入状态
  useEffect(() => {
    const api = window.onekit?.local
    if (!api?.onProvisioned) return
    return api.onProvisioned((result) => {
      if (result.okCount > 0) setAutoMessage(result.message)
      redetect(true)
    })
  }, [redetect])

  // 概览不再静默写配置：打开应用时统一检测，由「写入并打开」的确认触发写入

  // 自动配置的提示条 8 秒后自动收起：清单已经在讲同一件事，别让它一直挂在页面上
  useEffect(() => {
    if (!autoMessage) return
    const timer = window.setTimeout(() => setAutoMessage(''), 8000)
    return () => window.clearTimeout(timer)
  }, [autoMessage])

  const handleRefresh = (): void => {
    redetect(true)
    refresh()
  }

  return (
    <PageShell>
      <PageBody>
        {/* 页头：标题 + 刷新。刷新从筛选器下面挪出来，避免和余额抢位置 */}
        <header className="flex items-end justify-between gap-6">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.01em] text-ink">
              概览
            </h1>
            {profile?.name && (
              <p className="mt-1.5 truncate text-[12px] text-muted-2">{profile.name}</p>
            )}
          </div>
          <TextButton
            variant="quietPill"
            className="shrink-0"
            onClick={handleRefresh}
          >
            <RefreshCw size={12} strokeWidth={1.9} />
            {data ? `更新于 ${formatClock(data.updatedAt)}` : '刷新'}
          </TextButton>
        </header>

        <SetupChecklist apps={checklistApps} detected={localApps !== null} redetect={redetect} />

        {autoMessage && <Banner className="mt-3">{autoMessage}</Banner>}

        {needsPreference && (
          <Banner
            className="mt-3"
            action={
              <div className="flex items-center gap-1.5">
                <Button size="xs" onClick={() => navigate('/settings')}>
                  去选择
                </Button>
                <TextButton variant="quiet" onClick={handleDismissPreference}>
                  不用了
                </TextButton>
              </div>
            }
          >
            还没选默认模型，帮你按用途选一个？
          </Banner>
        )}

        {/* 应用状态：三张卡片一行铺满，不留 2+1 的空档 */}
        <div className="mt-4 grid grid-cols-3 gap-4">
          {visibleApps.map((app) => (
            <AppCard key={app.id} app={app} state={localApps?.[app.id]} loading={localLoading} />
          ))}
        </div>

        {/* 余额：整页唯一的视觉重心 */}
        <section className="mt-8">
          <div className="text-[12px] font-medium text-muted">可用余额</div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-[32px] font-bold leading-none tracking-[-0.02em] text-ink tabular">
              {data
                ? data.balance.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })
                : '—'}
            </span>
            <span className="text-[12px] font-medium text-muted">{CREDIT_UNIT}</span>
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
            {/* 统计区自带筛选：筛选本来就只作用于统计、趋势和明细，和余额无关 */}
            <section className="mt-8">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[14px] font-semibold text-ink">用量概览</h2>
                  <p className="mt-1 text-[12px] text-muted-2">
                    筛选只影响统计口径，不改变扣费
                  </p>
                </div>
                <Segmented value={filter} onChange={setFilter} options={filterOptions} />
              </div>

              <div className="mt-3">
                <StatsGrid data={data} />
              </div>
            </section>

            <div className="mt-4 grid grid-cols-[2fr_1fr] gap-4">
              <CostChart
                series={data.costSeries}
                total={data.costTotal}
                updatedAt={data.updatedAt}
                apps={data.sources ?? []}
              />
              <ModelDistribution models={data.models} />
            </div>

            <RequestTable
              requests={data.requests}
              filterLabel={filterLabel}
              onViewAll={() =>
                navigate(filter === 'all' ? '/requests' : `/requests?app=${encodeURIComponent(filter)}`)
              }
            />
          </>
        )}
      </PageBody>
    </PageShell>
  )
}
