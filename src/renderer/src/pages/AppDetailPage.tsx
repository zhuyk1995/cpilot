import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, RefreshCw } from 'lucide-react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { PageShell } from '../components/layout/PageShell'
import { AppGlyph } from '../components/overview/AppCard'
import { Banner } from '../components/ui/Banner'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { DefinitionList } from '../components/ui/DefinitionList'
import { ProgressBar } from '../components/ui/ProgressBar'
import { Toggle } from '../components/ui/Toggle'
import { BRAND } from '../brand'
import { appAccess, appOptions, apps, installTasks } from '../data/mock'
import { useLocalDetect } from '../lib/useLocalDetect'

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
    <div className={`flex items-start gap-3 px-5 py-[18px] ${className}`}>
      <span
        className={`mt-[3px] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full ${
          done ? 'bg-[#E7F3EF] text-teal' : 'bg-[#F1ECE3] text-[#A39B8F]'
        }`}
      >
        <Check size={11} strokeWidth={3.2} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
          <span>{title}</span>
          {badge && (
            <span className="rounded-[5px] border border-line px-[6px] py-[1px] text-[11px] font-normal text-muted-2">
              {badge}
            </span>
          )}
        </div>
        {desc && <div className="mt-1 text-[12px] leading-relaxed text-muted">{desc}</div>}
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
    <div className="flex items-center gap-4 px-5 py-[18px]">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-ink">{title}</div>
        <div className="mt-1 text-[12px] leading-relaxed text-muted">{desc}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {hint && <span className="text-[11px] text-muted-2">{hint}</span>}
        <Button variant={variant} size="sm" disabled={disabled} onClick={onAction}>
          {action}
        </Button>
      </div>
    </div>
  )
}

export function AppDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { apps: localApps, loading, redetect } = useLocalDetect()
  const [optionState, setOptionState] = useState<Record<string, boolean>>({})
  const [paused, setPaused] = useState(false)
  const [backup, setBackup] = useState<{ backupId: string; createdAt: string } | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [disabled, setDisabled] = useState(false)
  const [vaultHint, setVaultHint] = useState<string | null>(null)
  const app = apps.find((item) => item.id === id)

  // 本地保管的密钥指纹（vault 只回传后 4 位）
  useEffect(() => {
    const api = window.cpilot?.vault
    if (!api) return
    void api
      .status()
      .then((status) => setVaultHint(status.configured ? (status.hint ?? null) : null))
      .catch(() => setVaultHint(null))
  }, [])

  // 读取界面偏好：可选项开关与停用状态
  useEffect(() => {
    const api = window.cpilot?.prefs
    if (!api || !app) return

    void api
      .read()
      .then((prefs) => {
        setDisabled(prefs.disabled.includes(app.id))
        const own = prefs.options[app.id]
        if (own) {
          setOptionState((prev) => {
            const next = { ...prev }
            for (const [optionId, value] of Object.entries(own)) {
              next[`${app.id}:${optionId}`] = value
            }
            return next
          })
        }
      })
      .catch(() => undefined)
  }, [app])

  // 读取本目标最近一次备份，决定「恢复」是否可用
  useEffect(() => {
    const api = window.cpilot?.local
    if (!api || !app) return

    void api
      .backups()
      .then((list) => {
        const own = list
          .filter((item) => item.targetId === app.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        setBackup(own[0] ? { backupId: own[0].backupId, createdAt: own[0].createdAt } : null)
      })
      .catch(() => setBackup(null))
  }, [app])

  if (!app) return <Navigate to="/overview" replace />

  const handleRevert = async (): Promise<void> => {
    const api = window.cpilot?.local
    if (!api || !backup) return

    const result = await api.revert(backup.backupId)
    setActionMessage(
      result.ok
        ? result.alreadyRestored
          ? '配置已是备份状态，无需重复恢复。'
          : '已恢复接入前的配置。'
        : (result.message ?? '恢复失败')
    )
    if (result.ok) {
      redetect()
      setBackup(null)
    }
  }

  const handleToggleDisabled = async (): Promise<void> => {
    const api = window.cpilot?.prefs
    const next = !disabled
    setDisabled(next)
    if (!api) return

    try {
      await api.setDisabled({ appId: app.id, disabled: next })
      setActionMessage(next ? '已停用，将从概览中隐藏。' : '已恢复管理。')
    } catch {
      setDisabled(!next)
      setActionMessage('操作失败，请查看日志。')
    }
  }

  const backupHint = backup
    ? `备份于 ${new Date(backup.createdAt).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })}`
    : '暂无备份'

  const state = localApps?.[app.id]
  const installed = Boolean(state?.installed)
  const connected = Boolean(state?.connected)
  const version = state?.version
  const isCli = app.id === 'claude-code'
  const targetName = isCli ? 'Claude Code' : `${app.name} 桌面版`
  const access = appAccess[app.id]
  const install = installTasks[app.id]
  const installing = Boolean(install?.active)
  const installingOther = apps.find((item) => item.id !== app.id && installTasks[item.id]?.active)

  const statusText = installing
    ? `正在安装 · ${install?.stage} · 总进度 ${install?.progress}%`
    : loading
      ? '检测中…'
      : installed
        ? version
          ? `已就绪 · ${version}`
          : '已就绪'
        : '未安装'

  // 安装中用空心橙圈，已安装用实心绿点，未安装用灰点
  const dotClass = installing
    ? 'h-[7px] w-[7px] rounded-full border-[1.5px] border-orange bg-transparent'
    : `h-[6px] w-[6px] rounded-full ${loading ? 'bg-[#D8D2C6]' : installed ? 'bg-teal' : 'bg-[#C9C2B6]'}`

  return (
    <PageShell>
      <div className="flex items-start gap-4">
        <AppGlyph id={app.id} />

        <div className="min-w-0 flex-1">
          <h1 className="text-[30px] font-bold leading-tight tracking-[-0.01em] text-ink">{app.name}</h1>
          <div className="mt-1.5 flex items-center gap-3 text-[12px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className={dotClass} />
              {statusText}
            </span>
            <button
              type="button"
              onClick={redetect}
              className="flex items-center gap-1 text-orange transition-opacity hover:opacity-70"
            >
              <RefreshCw size={11} strokeWidth={2.2} />
              重新检测
            </button>
          </div>
        </div>

        {!installing && (
          <Button
            className="mt-1"
            iconRight={<span className="text-[13px] leading-none">↗</span>}
            onClick={() => console.log('[renderer] open app', app.id)}
          >
            打开
          </Button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
        <span className="rounded-[5px] border border-line bg-card px-[7px] py-[2px] text-[11px] text-muted-2">
          平台版本
        </span>
        <span className="text-ink-2">
          {targetName} {access.platformVersion}
        </span>
        <span
          className={`rounded-[5px] border px-[7px] py-[2px] text-[11px] ${
            connected ? 'border-line text-ink-2' : 'border-line text-muted-2'
          }`}
        >
          {connected ? `已接入 ${BRAND.platformName}` : '未接入'}
        </span>
      </div>

      {installing && install?.banner && <Banner className="mt-4 max-w-[720px]">{install.banner}</Banner>}
      {!installing && installingOther && (
        <Banner className="mt-4 max-w-[720px]">
          {installingOther.name} 正在安装，完成后即可操作本页。
        </Banner>
      )}

      <h2 className="mt-8 text-[15px] font-semibold text-ink">安装状态</h2>

      <Card className="mt-3 divide-y divide-[#EFE9DF]">
        <StatusRow
          done={connected}
          title="专用密钥与接入配置"
          right={connected ? `已配置 · 密钥尾号 ${access.keyTail}` : '未配置'}
        >
          {connected ? (
            <DefinitionList
              className="mt-2.5 max-w-[420px]"
              items={[
                {
                  label: '密钥',
                  value: vaultHint
                    ? `本地已保存 · 后四位 ${vaultHint}`
                    : `主 Key · 后四位 ${access.keyTail}`,
                  mono: true
                },
                { label: '计费', value: '按积分计费（1 积分 = ¥1）' },
                { label: '默认模型', value: access.model }
              ]}
            />
          ) : (
            <div className="mt-1 text-[12px] leading-relaxed text-muted">
              尚未在本机配置文件中找到受管键 ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN。
            </div>
          )}
        </StatusRow>

        <StatusRow
          done={installed}
          title={targetName}
          badge="平台版本"
          right={installed ? `已安装 · ${access.platformVersion}` : '未检测到'}
          desc={state?.binaryPath ? <span className="font-mono text-[11px] break-all">{state.binaryPath}</span> : undefined}
        />

        {appOptions[app.id].map((option) => {
          const optionKey = `${app.id}:${option.id}`
          const on = optionState[optionKey] ?? option.on

          return (
            <StatusRow
              key={option.id}
              done={on}
              title={option.label}
              badge="可选"
              desc={option.desc}
              right={
                <Toggle
                  on={on}
                  label={option.label}
                  onChange={(next) => {
                    setOptionState((prev) => ({ ...prev, [optionKey]: next }))
                    const api = window.cpilot?.prefs
                    if (!api) return
                    void api
                      .setOption({ appId: app.id, optionId: option.id, value: next })
                      .catch(() => setOptionState((prev) => ({ ...prev, [optionKey]: !next })))
                  }}
                />
              }
            />
          )
        })}

        {install?.subTask && (
          <StatusRow
            done={false}
            title={install.subTask.label}
            right={`${install.subTask.percent}%`}
            desc={install.subTask.note}
          >
            <div className="mt-2.5 space-y-1.5">
              <ProgressBar percent={install.subTask.percent} />
              <div className="text-[11px] text-muted-2">
                {paused ? '已暂停，点上方「继续安装」恢复下载' : install.subTask.detail}
              </div>
            </div>
          </StatusRow>
        )}
      </Card>

      {installing && (
        <div className="mt-3">
          <Button variant="outline" size="sm" onClick={() => setPaused((prev) => !prev)}>
            {paused ? '继续安装' : '暂停安装'}
          </Button>
        </div>
      )}

      <p className="mt-3 max-w-[620px] text-[12px] leading-relaxed text-muted-2">
        {installed
          ? '本机安装的版本不会由 CPilot 自动更新。如需升级，请在下方「管理」中重新安装，接入配置保持不变。'
          : '尚未检测到本机安装。接入平台后可在此完成下载与安装。'}
      </p>

      <h2 className="mt-8 text-[15px] font-semibold text-ink">管理</h2>

      <Card className="mt-3 divide-y divide-[#EFE9DF]">
        <ActionRow
          title={`${app.name} 接入配置`}
          desc="恢复为接入 CPilot 之前的配置文件。恢复后该应用将不再接入平台。"
          action="恢复"
          disabled={!backup}
          hint={backupHint}
          onAction={() => void handleRevert()}
        />
        <ActionRow
          title={`重新安装 ${app.name}`}
          desc="卸载当前版本并安装平台提供的最新版本，用于更新本机应用。专用密钥和接入配置保持不变。"
          action="重新安装"
          disabled
          hint="待接入"
        />
        <ActionRow
          title={`卸载 ${targetName}`}
          desc={`卸载本机安装的 ${targetName}。对话记录与设置默认保留，可在确认时选择一并删除。账号余额与专用密钥不受影响。`}
          action="卸载"
          variant="danger"
          disabled
          hint="待接入"
        />
        <ActionRow
          title={`${disabled ? '启用' : '停用'} ${app.name}`}
          desc={
            disabled
              ? '恢复由本产品管理，并重新出现在概览中。'
              : '不卸载应用，仅停止由本产品管理，并从概览中隐藏。之后可随时恢复管理。'
          }
          action={disabled ? '启用' : '停用'}
          onAction={() => void handleToggleDisabled()}
        />
      </Card>

      {actionMessage && (
        <p className="mt-3 text-[12px] text-ink-2">{actionMessage}</p>
      )}

      <div className="mt-6 flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate('/overview')}>
          返回概览
        </Button>
        {state?.error && <span className="text-[11px] text-muted-2">探测提示：{state.error}</span>}
      </div>
    </PageShell>
  )
}
