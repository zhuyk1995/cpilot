import { useEffect, useRef, useState } from 'react'
import type { ModelOption } from '@shared/local'
import { modelDisplayName } from '@shared/model-name'
import { Input } from './Input'
import { cn } from '../../lib/format'
import { failureText } from '../../lib/error-copy'

interface ModelPickerProps {
  label: string
  value: string
  onChange: (value: string) => void
  /** 拉列表时用的网关与密钥（密钥留空则由主进程回退到本地保管的那把） */
  baseUrl: string
  token: string
  placeholder?: string
  hint?: string
  className?: string
  /**
   * 外部环境变化信号（地址或密钥尾号）。变化时清掉上一次的错误与列表：
   * 否则「重新获取密钥」之后，红色的「密钥已失效」还挂在面板里，
   * 看起来像是新密钥没生效。
   */
  resetSignal?: string
}

/**
 * 模型输入 + 「获取模型列表」。
 * 列表来自网关的 GET /v1/models，选中即回填；也可以继续手输，不限制自定义模型名。
 */
export function ModelPicker({
  label,
  value,
  onChange,
  baseUrl,
  token,
  placeholder,
  hint,
  className = '',
  resetSignal = ''
}: ModelPickerProps) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [models, setModels] = useState<ModelOption[] | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const filterRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (open) filterRef.current?.focus()
  }, [open])

  // 地址或密钥变了：上一次的失败结论不再成立，清掉重新来
  useEffect(() => {
    setError('')
    setModels(null)
    setOpen(false)
    setFilter('')
  }, [resetSignal])

  const load = async (force = false): Promise<void> => {
    if (!force && models) {
      setOpen((prev) => !prev)
      return
    }

    const api = window.cpilot?.gateway
    if (!api?.models) {
      setError('当前环境不支持选择模型')
      setOpen(true)
      return
    }

    setOpen(true)
    setLoading(true)
    setError('')
    try {
      const result = await api.models({ baseUrl, token })
      if (!result.ok) {
        setModels(null)
        setError(failureText(result))
        return
      }
      setModels(result.models)
      if (result.models.length === 0) setError('暂时没有可选模型，可以直接填写模型名')
    } catch (failure) {
      console.warn('[renderer] load models failed', failure)
      setModels(null)
      setError(failureText({ ok: false }))
    } finally {
      setLoading(false)
    }
  }

  // 搜索同时匹配原始 id 与展示名，用户记得哪个都能找到
  const keyword = filter.trim().toLowerCase()
  const filtered = (models ?? []).filter((item) =>
    keyword
      ? item.id.toLowerCase().includes(keyword) ||
        modelDisplayName(item.id).toLowerCase().includes(keyword)
      : true
  )

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-muted">{label}</span>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="text-[12px] text-orange transition-opacity hover:opacity-70 disabled:opacity-50"
        >
          {loading ? '获取中…' : models ? (open ? '收起列表' : '选择模型') : '获取模型列表'}
        </button>
      </div>

      <Input
        className="mt-1 h-10 text-[13px]"
        placeholder={placeholder ?? 'claude-opus-5-5'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />

      {!open && value.trim() !== '' && modelDisplayName(value) !== value.trim() && (
        <p className="mt-1 text-[12px] text-muted-2">{modelDisplayName(value)}</p>
      )}
      {hint && !open && <p className="mt-1 text-[12px] text-muted-2">{hint}</p>}

      {open && (
        <div className="mt-1.5 overflow-hidden rounded-xl border border-line bg-card shadow-float">
          <div className="border-b border-line-soft p-2">
            <input
              ref={filterRef}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder={`筛选 ${models?.length ?? 0} 个模型`}
              className="h-8 w-full rounded-lg border border-line bg-cream px-2.5 text-[12px] text-ink outline-none placeholder:text-muted-2 focus:border-orange"
            />
          </div>

          <div className="max-h-[220px] overflow-y-auto py-1">
            {loading && <div className="px-3 py-2 text-[12px] text-muted">正在读取…</div>}
            {!loading && error && (
              <div className="px-3 py-2 text-[12px] text-danger">
                {error}
                <button
                  type="button"
                  onClick={() => void load(true)}
                  className="ml-2 underline underline-offset-2"
                >
                  重试
                </button>
              </div>
            )}
            {!loading && !error && filtered.length === 0 && (
              <div className="px-3 py-2 text-[12px] text-muted">没有匹配的模型</div>
            )}
            {!loading &&
              !error &&
              filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onChange(item.id)
                    setOpen(false)
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left transition-colors hover:bg-soft',
                    item.id === value && 'bg-soft'
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] text-ink-2">
                      {modelDisplayName(item.id)}
                    </span>
                    <span className="block truncate font-mono text-[11px] text-muted-2">
                      {item.id}
                    </span>
                  </span>
                  {item.ownedBy && (
                    <span className="shrink-0 text-[11px] text-muted-2">{item.ownedBy}</span>
                  )}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}
