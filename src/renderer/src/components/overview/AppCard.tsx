import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { LocalAppState } from '@shared/local'
import type { AppInfo } from '../../types'
import { AppGlyph } from '../ui/AppGlyph'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'

export function AppCard({
  app,
  state,
  loading = false
}: {
  app: AppInfo
  state?: LocalAppState
  loading?: boolean
}) {
  const navigate = useNavigate()
  const [message, setMessage] = useState<string | null>(null)

  /**
   * 概览只做状态展示，安装动作统一交给应用详情页。
   * 详情页会按平台清单判断有没有官方直链：没有就显示「准备中」。
   */
  const handleInstall = (): void => {
    navigate(`/apps/${app.id}`)
  }

  /** 打开按钮：一律启动本机安装的应用 */
  const handleOpen = async (): Promise<void> => {
    const api = window.cpilot?.local
    if (!api) {
      setMessage('浏览器预览不支持启动本机应用')
      return
    }
    try {
      const result = await api.open(app.id)
      setMessage(result.message ?? (result.ok ? '已启动' : '启动失败'))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '启动失败')
    }
    window.setTimeout(() => setMessage(null), 4000)
  }

  // DeepSeek / Loop 在应用内自己设置，CPilot 不代写配置，「配置改动需重启」对它们没有意义
  const selfManaged = app.id === 'deepseek' || app.id === 'loop' || app.id === 'aigc-studio'

  const status = (() => {
    if (!state) {
      return { dot: 'bg-idle', text: loading ? '检测中…' : '状态未知' }
    }
    // 还没拿到系统清单（首屏 fast 阶段）：别急着说未安装
    if (state.pending) {
      return { dot: 'bg-idle', text: '检测中…' }
    }
    if (!state.installed) {
      return { dot: 'bg-off', text: '未安装' }
    }
    if (state.updateAvailable) {
      return {
        dot: 'bg-orange',
        text: `可更新至 ${state.latestVersion ?? ''}`.trim()
      }
    }
    // 正在运行：配置改动要重启才生效，详情页可一键重启
    if (state.running) {
      return { dot: 'bg-teal', text: selfManaged ? '运行中' : '运行中 · 配置改动需重启' }
    }
    return { dot: 'bg-teal', text: state.version ? `已就绪 · ${state.version}` : '已就绪' }
  })()

  // 参考版式：logo + 名称/状态在上，两个操作按钮在下一行并撑满卡片宽度
  return (
    <Card className="flex flex-col gap-3 px-5 py-4 transition-shadow hover:shadow-card-hover">
      <div className="flex items-center gap-3">
        <AppGlyph id={app.id} size={44} icon={state?.icon} />

        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold tracking-tight text-ink">{app.name}</div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
            <span className={`h-[6px] w-[6px] shrink-0 rounded-full ${status.dot}`} />
            <span className="truncate">{message ?? status.text}</span>
          </div>
        </div>
      </div>

      {/*
        卡片底部：左边「管理」是纯文字次级动作，靠左与标题对齐；
        右边「打开」收成 36×36 图标按钮（已安装时是高频动作，不需要一直占一整条）。
        未安装时「安装」仍是文字按钮——这一卡的主行动不该让用户猜图标。
      */}
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center">
          <button
            type="button"
            onClick={() => navigate(`/apps/${app.id}`)}
            className="h-8 truncate rounded-lg pr-2 text-[12px] font-medium text-ink-2 transition-colors hover:text-ink"
          >
            管理
          </button>
        </div>
        {state?.installed ? (
          // 不用 Button：cn 只是字符串拼接，h-8 会被 size 里的 h-9 覆盖，这里直接写死尺寸
          <button
            type="button"
            aria-label={`打开 ${app.name}`}
            title={`打开 ${app.name}`}
            onClick={() => void handleOpen()}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-canvas transition-colors hover:bg-ink-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange/30"
          >
            <ArrowUpRight size={14} strokeWidth={2.1} />
          </button>
        ) : (
          <Button size="sm" className="flex-1 px-3" onClick={handleInstall}>
            安装
          </Button>
        )}
      </div>
    </Card>
  )
}
