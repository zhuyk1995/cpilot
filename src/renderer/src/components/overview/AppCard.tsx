import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { LocalAppState } from '@shared/local'
import type { AppInfo } from '../../types'
import { AppGlyph } from '../ui/AppGlyph'
import { Button, IconButton } from '../ui/Button'
import { Card } from '../ui/Card'
import { ProvisionDialog } from '../ui/ProvisionDialog'
import { outcomeText } from '../../lib/error-copy'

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
  /** 打开前检测到还没写入密钥：挂起一个待确认的打开动作 */
  const [pendingOpen, setPendingOpen] = useState(false)
  /** 确认弹窗要显示将写入的模型，否则用户不知道点下去还改了模型 */
  const [pendingModel, setPendingModel] = useState<string | undefined>()
  const [provisioning, setProvisioning] = useState(false)

  /**
   * 概览只做状态展示，安装动作统一交给应用详情页。
   * 详情页按清单判断：有直链就「下载安装」，没有就按原因给「去官网安装」或「安装方法」。
   */
  const handleInstall = (): void => {
    navigate(`/apps/${app.id}`)
  }

  /** 打开按钮：一律启动本机安装的应用 */
  const handleOpen = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) {
      setMessage('浏览器预览不支持启动本机应用')
      return
    }
    try {
      const result = await api.open(app.id)
      if (!result.ok && result.code === 'needs_provision') {
        setPendingModel(result.model)
        setPendingOpen(true)
        return
      }
      setMessage(outcomeText(result, '已启动'))
    } catch (error) {
      console.warn('[renderer] open app failed', error)
      setMessage(outcomeText({ ok: false }, '已启动'))
    }
    window.setTimeout(() => setMessage(null), 4000)
  }

  /** 用户确认：写入密钥后立即打开（写入失败则不启动，原样报错） */
  const confirmProvision = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) return
    setProvisioning(true)
    try {
      const result = await api.open(app.id, { provision: true })
      setPendingOpen(false)
      setMessage(outcomeText(result, '已启动'))
    } catch (error) {
      console.warn('[renderer] provision+open failed', error)
      setMessage(outcomeText({ ok: false }, '已启动'))
    } finally {
      setProvisioning(false)
      window.setTimeout(() => setMessage(null), 4000)
    }
  }

  // AIGC Studio 在应用内自己设置；DeepSeek / Loop / CallFans Lite 由 Onekit 写入
  const selfManaged = app.id === 'aigc-studio'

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
    // 正在运行：配置改动要重启才生效，详情页可一键重启；卡片只写「运行中」，
    // 这句话在卡片里会把状态行撑满，也解释不了什么
    if (state.running) {
      return { dot: 'bg-teal', text: '运行中' }
    }
    return { dot: 'bg-teal', text: state.version ? `已就绪 · ${state.version}` : '已就绪' }
  })()

  // 参考版式：logo + 名称/状态在上，两个操作按钮在下一行并撑满卡片宽度
  return (
    <>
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
        右边「打开」收成 32×32 图标按钮（已安装时是高频动作，不需要一直占一整条）。
        未安装时「安装」仍是文字按钮——这一卡的主行动不该让用户猜图标。
      */}
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="xs"
          className="-ml-2.5 px-2.5"
          onClick={() => navigate(`/apps/${app.id}`)}
        >
          管理
        </Button>
        {state?.installed ? (
          <IconButton variant="primary" label={`打开 ${app.name}`} onClick={() => void handleOpen()}>
            <ArrowUpRight size={15} strokeWidth={2.1} />
          </IconButton>
        ) : (
          <Button size="sm" className="min-w-[84px]" onClick={handleInstall}>
            安装
          </Button>
        )}
      </div>
    </Card>
    {pendingOpen && (
      <ProvisionDialog
        label={app.name}
        model={pendingModel}
        busy={provisioning}
        onCancel={() => setPendingOpen(false)}
        onConfirm={() => void confirmProvision()}
      />
    )}
    </>
  )
}
