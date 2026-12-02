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

  const status = (() => {
    if (!state) {
      return { dot: 'bg-idle', text: loading ? '检测中…' : '状态未知' }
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
      return { dot: 'bg-teal', text: '运行中 · 配置改动需重启' }
    }
    return { dot: 'bg-teal', text: state.version ? `已就绪 · ${state.version}` : '已就绪' }
  })()

  // 参考版式：logo + 名称/状态在上，两个操作按钮在下一行并撑满卡片宽度
  return (
    <Card className="flex flex-col gap-3 px-4 py-3.5 transition-shadow hover:shadow-card-hover">
      <div className="flex items-center gap-3">
        <AppGlyph id={app.id} size={44} />

        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold tracking-tight text-ink">{app.name}</div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
            <span className={`h-[6px] w-[6px] shrink-0 rounded-full ${status.dot}`} />
            <span className="truncate">{message ?? status.text}</span>
          </div>
        </div>
      </div>

      {/* 「管理」是次要动作：去掉描边，让每张卡片只留一个实心主按钮 */}
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="h-8 flex-1 px-3 text-[12px] font-medium text-ink-2 hover:bg-ink/5"
          onClick={() => navigate(`/apps/${app.id}`)}
        >
          管理
        </Button>
        {state?.installed ? (
          <Button
            size="sm"
            className="h-8 flex-1 px-3 text-[12px]"
            iconRight={<ArrowUpRight size={13} strokeWidth={2} />}
            onClick={() => void handleOpen()}
          >
            打开
          </Button>
        ) : (
          <Button size="sm" className="h-8 flex-1 px-3 text-[12px]" onClick={handleInstall}>
            安装
          </Button>
        )}
      </div>
    </Card>
  )
}
