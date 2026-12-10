import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { modelDisplayName } from '@shared/model-name'
import type { RequestLogItem, RequestLogModelOption } from '@shared/requests'
import { PageBody } from '../components/layout/PageBody'
import { PageShell } from '../components/layout/PageShell'
import { ModelFilter } from '../components/requests/ModelFilter'
import { Button, TextButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Segmented } from '../components/ui/Segmented'
import { failureText } from '../lib/error-copy'
import { appLabel } from '../lib/app-label'
import { CREDIT_UNIT, formatCredits, formatDateTime, formatInt } from '../lib/format'

const PAGE_SIZE = 30

const HEAD_CELL = 'py-2.5 text-[11px] font-normal text-muted-2'

type Status = 'all' | 'success' | 'failure'

const STATUS_OPTIONS: Array<{ value: Status; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'success', label: '成功' },
  { value: 'failure', label: '失败' }
]

/**
 * 请求明细页：概览「查看全部」的落地页。
 *
 * 只做在概览里做不了的事：翻页、按应用筛、按状态筛、按模型筛。
 * 不做导出与时间范围选择——先确认用户真的需要，避免这一页变成半个 BI 工具。
 *
 * 三个筛选都下推到接口（`sourceApp` / `status` / `model` 都是 usage/logs 的查询参数），
 * 不在内存里筛：分页之后在本地筛，只会把「第 1 页里匹配的那几条」翻出来。
 *
 * 筛选条件写进 URL query，这样刷新和「从概览带着应用进来」都能保持住。
 */
export function RequestsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const sourceApp = params.get('app') ?? ''
  const status = (params.get('status') as Status | null) ?? 'all'
  const model = params.get('model') ?? ''

  const [items, setItems] = useState<RequestLogItem[]>([])
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)
  const [modelOptions, setModelOptions] = useState<RequestLogModelOption[]>([])
  const [modelsLoading, setModelsLoading] = useState(true)
  const [modelsError, setModelsError] = useState('')

  const setFilter = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(params)
      if (value) next.set(key, value)
      else next.delete(key)
      setParams(next, { replace: true })
    },
    [params, setParams]
  )

  /** 首屏与筛选变化：从 0 重新取 */
  useEffect(() => {
    const api = window.cpilot?.api
    if (!api?.logs) {
      setPreview(true)
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    setError('')
    void api
      .logs({
        limit: PAGE_SIZE,
        offset: 0,
        ...(sourceApp ? { sourceApp } : {}),
        ...(model ? { model } : {}),
        ...(status === 'all' ? {} : { status })
      })
      .then((page) => {
        if (!alive) return
        if (!page.ok) {
          setError(failureText({ ok: false, code: page.code }))
          setItems([])
          setTotal(0)
          setHasMore(false)
          return
        }
        setItems(page.items)
        setTotal(page.total)
        setHasMore(page.hasMore)
      })
      .catch((err: unknown) => {
        console.warn('[renderer] load request logs failed', err)
        if (alive) setError(failureText({ ok: false }))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [sourceApp, model, status])

  const loadMore = (): void => {
    const api = window.cpilot?.api
    if (!api?.logs || loadingMore) return
    setLoadingMore(true)
    void api
      .logs({
        limit: PAGE_SIZE,
        offset: items.length,
        ...(sourceApp ? { sourceApp } : {}),
        ...(model ? { model } : {}),
        ...(status === 'all' ? {} : { status })
      })
      .then((page) => {
        if (!page.ok) {
          setError(failureText({ ok: false, code: page.code }))
          return
        }
        // 去重：分页期间有新请求进来时，相邻两页可能有重叠
        setItems((prev) => {
          const seen = new Set(prev.map((item) => item.id))
          return [...prev, ...page.items.filter((item) => !seen.has(item.id))]
        })
        setTotal(page.total)
        setHasMore(page.hasMore)
      })
      .catch(() => setError(failureText({ ok: false })))
      .finally(() => setLoadingMore(false))
  }

  /**
   * 模型筛选项：只跟应用走，不跟 model / status 走。
   *
   * 跟随 model 会让下拉在选中后只剩一项，改不回去；跟随 status 会让「失败」下的
   * 选项缩到只剩失败过的模型，切回「全部」还得重新拉一次。应用筛选必须跟：
   * 列出别的应用用过的模型，选中就是空表。
   */
  useEffect(() => {
    const api = window.cpilot?.api
    if (!api?.logModels) {
      setModelsLoading(false)
      return
    }
    let alive = true
    setModelsLoading(true)
    setModelsError('')
    void api
      .logModels(sourceApp ? { sourceApp } : {})
      .then((result) => {
        if (!alive) return
        if (!result.ok) {
          setModelOptions([])
          setModelsError(failureText({ ok: false, code: result.code }))
          return
        }
        setModelOptions(result.options)
      })
      .catch((err: unknown) => {
        console.warn('[renderer] load log model options failed', err)
        if (alive) setModelsError(failureText({ ok: false }))
      })
      .finally(() => {
        if (alive) setModelsLoading(false)
      })
    return () => {
      alive = false
    }
  }, [sourceApp])

  const apps = useMemo(() => {
    const seen = new Map<string, string>()
    for (const item of items) if (item.sourceApp) seen.set(item.sourceApp, item.sourceApp)
    return [...seen.keys()]
  }, [items])

  return (
    <PageShell>
      <PageBody>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.01em] text-ink">
              请求明细
            </h1>
            <p className="mt-1.5 text-[12px] text-muted-2">
              {loading
                ? '正在读取…'
                : `近 30 天共 ${formatInt(total)} 条${sourceApp ? ` · 已筛选 ${appLabel(sourceApp)}` : ''}${model ? ` · ${modelDisplayName(model)}` : ''}`}
            </p>
          </div>
          <TextButton variant="quiet" onClick={() => navigate('/overview')}>
            返回概览
          </TextButton>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Segmented
            value={status}
            onChange={(next) => setFilter('status', next === 'all' ? '' : next)}
            options={STATUS_OPTIONS}
          />
          {sourceApp && (
            <span className="flex items-center gap-1.5 rounded-full bg-soft px-2.5 py-1 text-[12px] text-ink-2">
              应用：{appLabel(sourceApp)}
              <button
                type="button"
                aria-label="清除应用筛选"
                className="text-muted transition-colors hover:text-ink"
                onClick={() => setFilter('app', '')}
              >
                ×
              </button>
            </span>
          )}
        </div>

        {preview && (
          <Card className="mt-4 px-5 py-5">
            <div className="text-[13px] font-semibold text-ink">浏览器预览没有真实数据</div>
            <p className="mt-1.5 max-w-[560px] text-[13px] leading-[1.75] text-muted">
              这一页读的是平台的真实请求记录，需要在安装好的客户端里登录后查看。
            </p>
          </Card>
        )}

        {!preview && error && (
          <Card className="mt-4 px-5 py-5">
            <div className="text-[13px] font-semibold text-ink">没有加载出来</div>
            <p className="mt-1.5 max-w-[560px] text-[13px] leading-[1.75] text-muted">{error}</p>
          </Card>
        )}

        {!preview && !error && (
          <Card className="mt-4">
            <table className="w-full table-fixed border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-line-soft">
                  <th className={`${HEAD_CELL} w-[128px] pl-5 text-left`}>时间</th>
                  <th className={`${HEAD_CELL} text-left`}>
                    <ModelFilter
                      value={model}
                      options={modelOptions}
                      loading={modelsLoading}
                      error={modelsError}
                      onChange={(id) => setFilter('model', id)}
                    />
                  </th>
                  {apps.length > 0 && <th className={`${HEAD_CELL} w-[104px] text-left`}>应用</th>}
                  <th className={`${HEAD_CELL} w-[80px] text-right`}>输入</th>
                  <th className={`${HEAD_CELL} w-[80px] text-right`}>输出</th>
                  <th className={`${HEAD_CELL} w-[80px] text-right`}>缓存</th>
                  <th className={`${HEAD_CELL} w-[104px] pr-5 text-right`}>
                    消耗 <span className="opacity-60">{CREDIT_UNIT}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading &&
                  Array.from({ length: 6 }).map((_, index) => (
                    <tr key={index} className="border-b border-line-soft last:border-0">
                      <td colSpan={7} className="px-5 py-3">
                        <div className="h-3 w-full animate-pulse rounded bg-skeleton" />
                      </td>
                    </tr>
                  ))}

                {!loading && items.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-[12px] text-muted-2">
                      这段时间没有请求记录
                    </td>
                  </tr>
                )}

                {!loading &&
                  items.map((item) => (
                    <tr
                      key={item.id}
                      className="border-b border-line-soft transition-colors last:border-0 hover:bg-cream"
                    >
                      <td className="py-2.5 pl-5 text-muted tabular">{formatDateTime(item.time)}</td>
                      <td className="truncate py-2.5 pr-4 text-ink-2" title={item.model}>
                        {modelDisplayName(item.model)}
                        {item.status === 'failure' && (
                          <span className="ml-1.5 text-[11px] text-danger">失败</span>
                        )}
                      </td>
                      {apps.length > 0 && (
                        <td className="truncate py-2.5 text-muted-2">
                          {item.sourceApp ? appLabel(item.sourceApp) : '—'}
                        </td>
                      )}
                      <td className="py-2.5 text-right text-muted tabular">{formatInt(item.input)}</td>
                      <td className="py-2.5 text-right text-muted tabular">{formatInt(item.output)}</td>
                      <td className="py-2.5 text-right text-muted tabular">
                        {item.cache ? formatInt(item.cache) : '—'}
                      </td>
                      <td className="py-2.5 pr-5 text-right text-ink-2 tabular">
                        {formatCredits(item.cost)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>

            {!loading && (
              <div className="flex items-center justify-center gap-3 border-t border-line-soft px-5 py-3.5">
                {hasMore ? (
                  <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore}>
                    {loadingMore ? '正在加载…' : '加载更多'}
                  </Button>
                ) : (
                  items.length > 0 && <span className="text-[12px] text-muted-2">已经到底了</span>
                )}
              </div>
            )}
          </Card>
        )}
      </PageBody>
    </PageShell>
  )
}
