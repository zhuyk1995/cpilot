import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowUpRight, Check, RefreshCw } from 'lucide-react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import type { AccessSnapshot, AppInstallProgress, InstallerInfo, LocalAppState } from '@shared/local'
import { modelDisplayName } from '@shared/model-name'
import { needsRestartFor } from '@shared/restart'
import { PageBody } from '../components/layout/PageBody'
import { PageShell } from '../components/layout/PageShell'
import { AppGlyph } from '../components/ui/AppGlyph'
import { Banner } from '../components/ui/Banner'
import { Button, TextButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ProvisionDialog } from '../components/ui/ProvisionDialog'
import { ProgressBar } from '../components/ui/ProgressBar'
import { BRAND } from '../brand'
import { apps } from '../data/mock'
import { formatBytes, formatEta, formatSpeed } from '../lib/format'
import { useInstallProgress } from '../lib/installStore'
import { failureText, outcomeText } from '../lib/error-copy'
import { useLocalDetect } from '../lib/useLocalDetect'
import { notifyPrefsChanged } from '../lib/usePrefs'

function StatusRow({
  done,
  title,
  badge,
  desc,
  right,
  children,
  className = ''
}: {
  done: boolean
  title: string
  badge?: string
  desc?: ReactNode
  right?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={`flex items-start gap-3.5 px-5 py-4 ${className}`}>
      {/* 未完成不画对勾：以前两步都显示 ✓，等于告诉用户「都做好了」 */}
      <span
        className={`mt-[3px] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full ${
          done ? 'bg-done-soft text-teal' : 'border border-line'
        }`}
      >
        {done ? (
          <Check size={11} strokeWidth={3.2} />
        ) : (
          <span className="h-1 w-1 rounded-full bg-muted-2/50" aria-hidden="true" />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
          <span>{title}</span>
          {badge && (
            <span className="rounded-[5px] border border-line px-1.5 py-px text-[11px] font-normal leading-4 text-muted-2">
              {badge}
            </span>
          )}
        </div>
        {desc && <div className="mt-1 text-[12px] leading-[1.65] text-muted">{desc}</div>}
        {children}
      </div>

      {right && <div className="shrink-0 pt-[1px] text-[12px] text-muted">{right}</div>}
    </div>
  )
}

function ActionRow({
  title,
  desc,
  action,
  disabled,
  hint,
  variant = 'outline',
  onAction
}: {
  title: string
  desc: string
  action: string
  disabled?: boolean
  hint?: string
  variant?: 'outline' | 'danger'
  onAction?: () => void
}) {
  return (
    <div className="flex items-center gap-4 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-ink">{title}</div>
        <div className="mt-1 text-[12px] leading-[1.65] text-muted">{desc}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {hint && <span className="text-[12px] text-muted-2">{hint}</span>}
        <Button
          variant={variant}
          size="sm"
          className="w-[92px]"
          disabled={disabled}
          onClick={onAction}
        >
          {action}
        </Button>
      </div>
    </div>
  )
}

const PHASE_LABEL: Record<AppInstallProgress['phase'], string> = {
  download: '正在下载安装包',
  verify: '正在确认安装包',
  install: '正在启动安装程序',
  done: '安装包已就绪',
  error: '下载或安装失败'
}

export function AppDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { apps: localApps, loading, redetect, scannedAt } = useLocalDetect()
  const [backup, setBackup] = useState<{
    backupId: string
    createdAt: string
    created?: boolean
  } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  /** 上一次安装失败：顶部横幅据此给出「重新下载」，而不是让用户自己去底下找按钮 */
  const [installFailed, setInstallFailed] = useState(false)
  const [disabled, setDisabled] = useState(false)

  const [access, setAccess] = useState<AccessSnapshot | null>(null)
  const [installer, setInstaller] = useState<InstallerInfo | null>(null)
  const [installing, setInstalling] = useState(false)
  const [configuring, setConfiguring] = useState(false)
  const [checking, setChecking] = useState(false)
  const [restarting, setRestarting] = useState(false)

  /** 打开前检测到还没写入密钥：等用户确认后再写 */
  const [pendingOpen, setPendingOpen] = useState(false)
  /** 确认弹窗要显示将写入的模型，否则用户不知道点下去还改了模型 */
  const [pendingModel, setPendingModel] = useState<string | undefined>()
  const [provisioning, setProvisioning] = useState(false)

  const app = apps.find((item) => item.id === id)
  const targetId = app?.id
  const progress = useInstallProgress(targetId ?? '')

  const state: LocalAppState | undefined = targetId ? localApps?.[targetId] : undefined

  const refreshAccess = useCallback(async (): Promise<void> => {
    if (!targetId) return
    const api = window.onekit?.local
    if (!api) return
    try {
      setAccess(await api.access(targetId))
      setInstaller((await api.installer(targetId)) ?? null)
    } catch {
      setAccess(null)
    }
  }, [targetId])

  useEffect(() => {
    void refreshAccess()
  }, [refreshAccess])

  // 备份列表：决定「恢复」是否可用
  useEffect(() => {
    const api = window.onekit?.local
    if (!api || !targetId) return

    void api
      .backups()
      .then((list) => {
        // 取最早一次：那才是「接入之前」的状态；最近一次里可能已经带着上一把密钥
        const own = list
          .filter((item) => item.targetId === targetId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        setBackup(
          own[0]
            ? { backupId: own[0].backupId, createdAt: own[0].createdAt, created: own[0].created }
            : null
        )
      })
      .catch(() => setBackup(null))
  }, [targetId])

  // 界面偏好：停用状态
  useEffect(() => {
    const api = window.onekit?.prefs
    if (!api || !targetId) return
    void api
      .read()
      .then((prefs) => setDisabled(prefs.disabled.includes(targetId)))
      .catch(() => undefined)
  }, [targetId])

  // 下载完成 / 失败后重新探测，界面上的「已安装」才是真的
  useEffect(() => {
    if (!progress) return
    if (progress.phase === 'done' || progress.phase === 'error') {
      setInstalling(false)
      setInstallFailed(progress.phase === 'error')
      setMessage(progress.phase === 'error' ? failureText(progress) : (progress.message ?? null))
      redetect(true)
      void refreshAccess()
    }
  }, [progress, redetect, refreshAccess])

  if (!app) return <Navigate to="/overview" replace />

  const installed = Boolean(state?.installed)
  const isCli = app.id === 'claude-code'
  // AIGC Studio 的模型信息在应用内设置；DeepSeek / Loop / CallFans Lite 支持由 Onekit 写入
  const selfManaged = app.id === 'aigc-studio'
  const connected = Boolean(access?.configured ?? state?.connected)
  const version = state?.version
  const targetName = isCli ? 'Claude Code' : `${app.name} 桌面版`
  const model = access?.model ?? state?.model
  const cliCommand = isCli ? 'claude' : undefined
  /** 应用正在运行（只用于文案，例如「配置已写入，点上方…」） */
  const running = Boolean(state?.running)
  /**
   * 要不要提示重启：比的是「我们上次写配置的时间」与「当前实例启动的时间」。
   * 只看 running 会永远提示——重启之后进程照样在跑，用户就会看到「重启了还让我重启」。
   */
  const restartNeeded = needsRestartFor({
    running: state?.running,
    runningSince: state?.runningSince,
    lastWriteAt: state?.lastWriteAt
  })

  const pending = Boolean(state?.pending)
  const statusText = loading || pending
    ? '检测中…'
    : installed
      ? version
        ? `已就绪 · ${version}`
        : '已就绪'
      : '未安装'

  /** 结果可能来自缓存：把扫描时间说清楚，用户才知道是不是刚查的 */
  const scannedLabel = (() => {
    if (!scannedAt) return ''
    const diff = Date.now() - new Date(scannedAt).getTime()
    if (diff < 60_000) return '刚刚'
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
    return `${Math.floor(diff / 3_600_000)} 小时前`
  })()

  const dotClass = `h-[6px] w-[6px] rounded-full ${
    loading || pending ? 'bg-idle' : installed ? 'bg-teal' : 'bg-off'
  }`

  const handleOpen = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) {
      setMessage('浏览器预览环境不支持启动本机应用')
      return
    }
    const result = await api.open(app.id)
    if (!result.ok && result.code === 'needs_provision') {
      setPendingModel(result.model)
      setPendingOpen(true)
      return
    }
    setMessage(outcomeText(result, '已启动'))
  }

  /** 用户确认：写入密钥后立即打开；写入失败就不启动，原样报错 */
  const confirmProvision = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) return
    setProvisioning(true)
    try {
      const result = await api.open(app.id, { provision: true })
      setPendingOpen(false)
      setMessage(outcomeText(result, '已启动'))
      if (result.ok) {
        redetect(true)
        void refreshAccess()
      }
    } finally {
      setProvisioning(false)
    }
  }

  /** 一键把「设置 → 模型与密钥」里的默认值写进本机应用，不暴露任何字段 */
  const handleAutoConfigure = async (): Promise<void> => {
    const api = window.onekit?.local
    const gatewayApi = window.onekit?.gateway
    if (!api || !gatewayApi) {
      setMessage('当前环境不支持自动配置')
      return
    }

    setConfiguring(true)
    setMessage(null)
    try {
      const settings = await gatewayApi.get()
      if (!settings.baseUrl) {
        setMessage('配置还没准备好，请先在「设置」里完成一次配置')
        return
      }
      const result = await api.writeAccess({
        targetId: app.id,
        baseUrl: settings.baseUrl,
        token: '',
        model: settings.model || undefined
      })
      setMessage(
        result.ok
          ? isCli
            ? '配置已写入，新开一个终端再运行 claude 即可'
            : result.changed === false
              ? '配置本来就是最新的，不需要重启。'
              : running
                ? '配置已写入，点上方「重启应用」后生效'
                : '已完成配置，下次打开应用直接生效'
          : failureText(result)
      )
      if (result.ok) {
        setAccess(result.state ?? null)
        redetect(true)
      }
    } catch (error) {
      console.warn('[renderer] write access failed', error)
      setMessage(failureText({ ok: false }))
    } finally {
      setConfiguring(false)
    }
  }

  /** 重启应用：结束进程后重新打开，让新写入的配置生效 */
  const handleRestart = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) {
      setMessage('浏览器预览环境不支持重启应用')
      return
    }
    setRestarting(true)
    setMessage(null)
    try {
      const result = await api.restart(app.id)
      setMessage(outcomeText(result, `正在重新启动 ${app.name}…`))
      if (result.ok) window.setTimeout(() => redetect(true), 2500)
    } catch (error) {
      console.warn('[renderer] restart app failed', error)
      setMessage(failureText({ ok: false }))
    } finally {
      setRestarting(false)
    }
  }

  const handleInstall = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) {
      setMessage('浏览器预览环境不支持下载安装')
      return
    }
    setInstalling(true)
    setInstallFailed(false)
    setMessage(null)
    try {
      const result = await api.install(app.id)
      setInstallFailed(!result.ok)
      setMessage(outcomeText(result, '安装程序已启动'))
      if (result.ok) redetect(true)
    } catch (error) {
      console.warn('[renderer] install app failed', error)
      setInstallFailed(true)
      setMessage(failureText({ ok: false }))
    } finally {
      setInstalling(false)
    }
  }

  /** 强制从清单拉一次最新版本，再重新探测比对 */
  const handleCheckUpdate = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) return
    setChecking(true)
    try {
      const info = await api.installer(app.id, true)
      setInstaller(info ?? null)
      redetect(true)
      setMessage(
        info?.latestVersion
          ? `最新版本 ${info.latestVersion}，正在核对本机版本…`
          : '暂时查不到最新版本，请稍后再试。'
      )
    } finally {
      setChecking(false)
    }
  }

  const handleUninstall = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) return
    if (!window.confirm(`确认卸载 ${targetName}？对话记录与设置默认保留。`)) return

    const result = await api.uninstall(app.id)
    setMessage(outcomeText(result, '已卸载'))
    if (result.ok) redetect(true)
  }

  const handleRevert = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api || !backup) return

    const result = await api.revert(backup.backupId)
    setMessage(
      result.ok
        ? result.alreadyRestored
          ? '配置已是备份状态，无需重复恢复。'
          : '已恢复接入前的配置。'
        : failureText(result)
    )
    if (result.ok) {
      redetect(true)
      setBackup(null)
      void refreshAccess()
    }
  }

  const handleToggleDisabled = async (): Promise<void> => {
    const api = window.onekit?.prefs
    const next = !disabled
    setDisabled(next)
    if (!api) return

    try {
      await api.setDisabled({ appId: app.id, disabled: next })
      notifyPrefsChanged()
      setMessage(next ? '已停用，将从概览中隐藏。' : '已恢复管理。')
    } catch {
      setDisabled(!next)
      setMessage('操作失败，请查看日志。')
    }
  }

  const backupHint = backup
    ? backup.created
      ? '接入时新建，恢复将删除该文件'
      : `备份于 ${new Date(backup.createdAt).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit'
        })}`
    : '暂无备份'

  const canDownload = Boolean(installer?.hasDirectDownload)
  /**
   * 清单里明确没有当前系统的包（例如 Loop 目前只有 Windows 安装包）。
   * 这跟「没有直链」不一样：前者等下去也不会有，后者是我们暂时没给。
   */
  const platformBlocked = Boolean(installer?.unsupportedPlatform)
  const platformHint = installer?.platformNote ?? '当前系统暂时没有对应的安装包'
  /**
   * 没有直链时的真实原因，决定按钮说什么：
   * - 平台不支持 → 「暂无本平台安装包」
   * - CLI（Claude Code）→ 给安装命令，本来就没有安装包
   * - 其余（Claude 桌面端按地区分发，国内直链不可达）→ 「去官网安装」
   */
  const manualInstall = !canDownload && !platformBlocked
  const installAction = platformBlocked ? '暂无本平台安装包' : isCli ? '查看安装方法' : '去官网安装'
  const handleOpenDownloadPage = (): void => {
    const url = installer?.pageUrl
    if (url) void window.onekit?.app?.openUrl(url)
  }

  return (
    <PageShell>
      {/* 与设置页同一套版心：窗口变宽时内容居中，不贴左上角 */}
      <PageBody>
      <div className="flex items-start gap-4">
        <AppGlyph id={app.id} icon={state?.icon} />

        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.01em] text-ink">{app.name}</h1>
          <div className="mt-1.5 flex items-center gap-3 text-[12px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className={dotClass} />
              {statusText}
            </span>
            <TextButton variant="quiet" onClick={() => redetect(true)}>
              <RefreshCw size={11} strokeWidth={2.2} />
              重新检测
            </TextButton>
            {installed && (
              <TextButton
                variant="quiet"
                onClick={() => void handleCheckUpdate()}
                disabled={checking}
              >
                {checking ? '检查中…' : '检查更新'}
              </TextButton>
            )}
          </div>
        </div>

        <Button
          className="mt-0.5 min-w-[84px] shrink-0"
          iconRight={<ArrowUpRight size={14} strokeWidth={2.1} />}
          onClick={() => void handleOpen()}
          disabled={!installed}
        >
          打开
        </Button>
      </div>

      {/* 只留「装的是哪个 + 接没接上」；版本已在上面的状态行，不重复第四遍 */}
      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted">
        <span>{targetName}</span>
        <span
          className={`rounded-[5px] px-1.5 py-px text-[11px] leading-4 ${
            selfManaged
              ? 'border border-line text-muted-2'
              : connected
                ? 'bg-done-soft text-teal'
                : 'border border-line text-muted-2'
          }`}
        >
          {selfManaged ? '在应用内设置' : connected ? `已接入 ${BRAND.platformName}` : '未接入'}
        </span>
        {scannedLabel && <span className="text-muted-2">· 检测于 {scannedLabel}</span>}
      </div>

      {/*
        结果消息必须贴着操作发生的位置。
        原先它渲染在页面最底部（「管理」卡片之下），而「下载安装」按钮在顶部：
        下载失败时用户停在顶部，看到的是按钮恢复原状、什么都没变，
        滚动到底才会发现一行红字——现象就是「点了没反应」。
      */}
      {message && (
        <Banner
          className="mt-4"
          tone={installing ? 'info' : 'warn'}
          action={
            !installing && installFailed ? (
              <Button size="sm" variant="outline" onClick={() => void handleInstall()}>
                重新下载
              </Button>
            ) : undefined
          }
        >
          {message}
        </Banner>
      )}

      {!loading && !pending && !installed && (
        <Banner
          className="mt-4"
          tone="warn"
          action={
            <Button
              size="sm"
              onClick={() => void (canDownload ? handleInstall() : handleOpenDownloadPage())}
              disabled={installing || platformBlocked}
            >
              {canDownload ? '下载安装' : installAction}
            </Button>
          }
        >
          未检测到 {targetName}
          {platformBlocked
            ? `。${platformHint}。`
            : installer?.sizeHint
              ? `（安装包${installer.sizeHint}）`
              : ''}
          {isCli
            ? '。这是命令行工具，用 npm 或官方安装脚本装好，这里会自动识别。'
            : manualInstall
              ? '。官方安装包按地区分发，请到官网下载安装，装好后这里会自动更新状态。'
              : platformBlocked
                ? '。你可以先到官网下载安装，装好之后这里会自动更新状态。'
                : '。安装好之后，这里会自动更新状态。'}
        </Banner>
      )}

      {installed && restartNeeded && !selfManaged && (
        <Banner
          className="mt-4"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleRestart()}
              disabled={restarting}
            >
              {restarting ? '重启中…' : '重启应用'}
            </Button>
          }
        >
          {app.name} 正在运行，且这次运行启动后配置被改过。重启后才能读到新配置。
        </Banner>
      )}

      {installed && state?.updateAvailable && (
        <Banner
          className="mt-4"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void (canDownload ? handleInstall() : handleOpenDownloadPage())}
              disabled={installing}
            >
              {canDownload ? '立即更新' : isCli ? '安装方法' : '去官网更新'}
            </Button>
          }
        >
          发现新版本 {state.latestVersion}（当前 {version ?? '未知'}）
          {installer?.notes ? `：${installer.notes}` : '。'}
          {canDownload ? '覆盖安装不会改动接入配置。' : '请在官网完成更新，装好后这里会自动识别。'}
        </Banner>
      )}

      {progress && progress.phase !== 'done' && (
        <Banner className="mt-4">
          {PHASE_LABEL[progress.phase]} · {progress.message ?? `${progress.percent}%`}
        </Banner>
      )}

      <h2 className="mt-8 text-[14px] font-semibold text-ink">安装状态</h2>

      <Card className="mt-3 divide-y divide-line-soft">
        {/* 配置状态：只显示结果，字段全部隐藏；未配置时一键写入默认值 */}
        <StatusRow
          done={connected}
          title="应用配置"
          right={
            selfManaged ? (
              <span className="text-[12px] text-muted-2">在应用内设置</span>
            ) : connected ? (
              <TextButton variant="quietSoft" onClick={() => navigate('/settings')}>
                重新配置
              </TextButton>
            ) : (
              <TextButton
                variant="accentSoft"
                onClick={() => void handleAutoConfigure()}
                disabled={configuring}
              >
                {configuring ? '配置中…' : '自动配置'}
              </TextButton>
            )
          }
          desc={
            selfManaged
              ? `模型与密钥请在 ${app.name} 应用内填写，本工具不改写它的设置`
              : connected
                ? `已自动配置 · ${model ? modelDisplayName(model) : '默认模型'}`
                : '点「自动配置」即可完成，不需要改文件'
          }
        />

        <StatusRow
          done={installed}
          title={targetName}
          badge={installed ? '已安装' : '未安装'}
          desc={
            installed
              ? '已安装在本机，点右上角「打开」即可使用'
              : platformBlocked
                ? '当前系统没有对应的安装包，暂时不能在这里下载'
                : canDownload
                  ? '本机还没有检测到这个应用，可在下方「管理」里下载安装'
                  : isCli
                    ? '本机还没有检测到这个命令，在终端用 npm 或官方安装脚本安装'
                    : '本机还没有检测到这个应用，请到官网下载安装'
          }
        />

        {progress && (
          <StatusRow
            done={progress.phase === 'done'}
            title={PHASE_LABEL[progress.phase]}
            right={`${progress.percent}%`}
            desc={progress.message}
          >
            <div className="mt-2.5 space-y-1.5">
              <ProgressBar percent={progress.percent} />
              <div className="text-[12px] text-muted-2">
                {progress.total > 0
                  ? `${formatBytes(progress.received)} / ${formatBytes(progress.total)}`
                  : formatBytes(progress.received)}
                {progress.bytesPerSecond > 0 ? ` · ${formatSpeed(progress.bytesPerSecond)}` : ''}
                {(() => {
                  const eta = formatEta(progress.received, progress.total, progress.bytesPerSecond)
                  return eta ? ` · ${eta}` : ''
                })()}
              </div>
            </div>
          </StatusRow>
        )}
      </Card>

      <p className="mt-3 max-w-[620px] text-[12px] leading-[1.7] text-muted-2">
        {installed
          ? '需要升级时在下方「管理」里更新，已有配置会保持不变。'
          : canDownload
            ? '还没安装。点「下载安装」会自动下载并拉起安装程序。'
            : isCli
              ? '还没安装。这是命令行工具，在终端用 npm 或官方安装脚本安装。'
              : '还没安装。官方安装包按地区分发，请到官网下载安装。'}
      </p>

      <h2 className="mt-8 text-[14px] font-semibold text-ink">管理</h2>

      <Card className="mt-3 divide-y divide-line-soft">
        <ActionRow
          title="恢复本机配置"
          desc={
            backup?.created
              ? '这个配置文件是 Onekit 新建的，恢复会把它删掉。'
              : '把本机配置恢复到 Onekit 配置之前的样子。'
          }
          action="恢复"
          disabled={!backup}
          hint={backupHint}
          onAction={() => void handleRevert()}
        />
        <ActionRow
          title={
            state?.updateAvailable
              ? `更新 ${app.name} 到 ${state.latestVersion}`
              : installed
                ? `重新安装 ${app.name}`
                : `安装 ${app.name}`
          }
          desc={
            state?.updateAvailable
              ? '覆盖安装最新版本，完成后自动检测，配置保持不变。'
              : canDownload
                ? '下载并启动安装程序，配置保持不变。'
                : platformBlocked
                  ? `${platformHint}，暂不能在这个入口安装。`
                  : isCli
                    ? '命令行工具没有安装包，在终端执行安装命令后再回来检测。'
                    : '官方安装包按地区分发，国内直链不可达，请到官网下载安装。'
          }
          action={
            state?.updateAvailable
              ? '立即更新'
              : canDownload
                ? installed
                  ? '重新安装'
                  : '下载安装'
                : platformBlocked
                  ? '不可用'
                  : isCli
                    ? '安装方法'
                    : '去官网'
          }
          hint={installing ? '进行中' : undefined}
          disabled={installing || (!canDownload && platformBlocked)}
          onAction={() => void (canDownload ? handleInstall() : handleOpenDownloadPage())}
        />
        <ActionRow
          title={`卸载 ${targetName}`}
          desc={`卸载 ${targetName}。对话记录与设置默认保留，账号余额不受影响。`}
          action="卸载"
          variant="danger"
          disabled={!installed}
          onAction={() => void handleUninstall()}
        />
        <ActionRow
          title={`${disabled ? '启用' : '停用'} ${app.name}`}
          desc={
            disabled
              ? '恢复管理，并重新出现在概览里。'
              : '不卸载，只是从概览里隐藏，之后可以随时恢复。'
          }
          action={disabled ? '启用' : '停用'}
          onAction={() => void handleToggleDisabled()}
        />
      </Card>

      {/* 消息统一在顶部横幅渲染，这里不再重复一份（否则同一句话出现两次） */}

      {cliCommand && (
        <p className="mt-6 text-[12px] text-muted-2">
          在终端执行 <span className="font-mono">{cliCommand}</span> 也可启动
        </p>
      )}
      {pendingOpen && (
        <ProvisionDialog
          label={app.name}
          model={pendingModel}
          busy={provisioning}
          onCancel={() => setPendingOpen(false)}
          onConfirm={() => void confirmProvision()}
        />
      )}
      </PageBody>
    </PageShell>
  )
}
