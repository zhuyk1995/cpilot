import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { GatewaySettings, ProbeResult } from '@shared/local'
import { ALERT_THRESHOLDS } from '@shared/alerts'
import type { ModelPreferenceId } from '@shared/model-preset'
import type { ThemePreference } from '@shared/appearance'
import type { UpdateCheckResult } from '@shared/update'
import { PageBody } from '../components/layout/PageBody'
import { PageShell } from '../components/layout/PageShell'
import { ChangelogDialog } from '../components/settings/ReleaseNotes'
import { TutorialDialog } from '../components/settings/TutorialDialog'
import {
  DiagnosticsPreviewDialog,
  type DiagnosticsPreview
} from '../components/settings/DiagnosticsPreviewDialog'
import { RotateKeyDialog } from '../components/settings/RotateKeyDialog'
import { UpdateDialog } from '../components/settings/UpdateDialog'
import { Button, TextButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { ModelPicker } from '../components/ui/ModelPicker'
import { Segmented } from '../components/ui/Segmented'
import { Toggle } from '../components/ui/Toggle'
import { BRAND } from '../brand'
import { CHANGELOG } from '../data/changelog'
import { device } from '../data/mock'
import { applyToInstalledAgents } from '../lib/applyAll'
import { failureText, outcomeText } from '../lib/error-copy'
import { formatPhoneAccount, isPhoneAccount } from '../lib/format'
import { useAppearance } from '../lib/appearance'
import { notifyPrefsChanged, usePrefs } from '../lib/usePrefs'
import { useProfile } from '../lib/useProfile'

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' }
]

/**
 * 设置行：左边标题 + 说明，右边控件。
 * 之前所有行都是「灰色小标签在左、值右对齐」，长版本号和长段落都靠右堆，整页看着散。
 */
function Row({
  title,
  value,
  desc,
  children
}: {
  title: string
  /** 跟在标题后面的值：邮箱、设备编号这类短信息，贴着标题读比甩到最右端好找 */
  value?: React.ReactNode
  desc?: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-6 py-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="shrink-0 text-[13px] font-medium text-ink">{title}</span>
          {value}
        </div>
        {desc && <p className="mt-1.5 text-[12px] leading-[1.65] text-muted">{desc}</p>}
      </div>
      {children && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5">{children}</div>
      )}
    </div>
  )
}

/** 长文本块：标题在上、正文整行铺开（隐私条款这类左右分栏很难读） */
function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="py-4">
      <div className="text-[13px] font-medium text-ink">{title}</div>
      <div className="mt-1.5 max-w-[660px] text-[13px] leading-[1.75] text-muted">{children}</div>
    </div>
  )
}

/**
 * 分区标签：设置页的九个分区是「分组名」，不是内容标题。
 * 12px 中灰压到行标题之下，卡片里的「邮箱 / 主题 / 版本」才是主角——之前它和行标题
 * 同为 14px 重黑，九个分区排下来像一串等重的黑标题，整页看不出从属关系。
 * 颜色用 ink-2 而不是 muted-2：12px 属于正文级字号，在米白底上要守住 4.5:1。
 */
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[12px] font-medium tracking-[0.02em] text-ink-2">{children}</h2>
  )
}

export function SettingsPage() {
  const navigate = useNavigate()
  const [autoStart, setAutoStart] = useState(true)
  const [copied, setCopied] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [info, setInfo] = useState({ version: '—', deviceId: device.id, logDir: '' })
  const { profile } = useProfile()
  // 有的账户只有手机号：标签与格式都跟着值走，不硬套「邮箱」
  const account = profile?.email || profile?.phone
  const accountIsPhone = isPhoneAccount(account)
  const {
    preference: theme,
    resolved: resolvedTheme,
    error: themeError,
    setPreference
  } = useAppearance()

  /** 版本感知：主进程后台检查的结果 + 手动检查的即时结果 */
  const [update, setUpdate] = useState<UpdateCheckResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkMessage, setCheckMessage] = useState('')
  const [checkOk, setCheckOk] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [changelogOpen, setChangelogOpen] = useState(false)
  /** 余额 / 预算提醒开关（系统通知） */
  const [alertsOn, setAlertsOn] = useState(true)
  const hasUpdate = Boolean(update?.hasUpdate)

  /** 全局接入默认值：地址 / 模型 / 密钥尾号；密钥明文永不回传 */
  const [gateway, setGateway] = useState<GatewaySettings | null>(null)
  const [gatewayForm, setGatewayForm] = useState({ baseUrl: '', token: '', model: '' })

  /**
   * 地址是否还是平台网关。
   * 平台签发的密钥只对平台网关有效；填了第三方聚合站却继续用平台密钥，
   * 请求必然 401，而且重新登录也解决不了（拿到的还是同一把）。
   */
  const hostOf = (value?: string): string => {
    try {
      return new URL(value ?? '').host
    } catch {
      return ''
    }
  }
  const currentHost = hostOf(gatewayForm.baseUrl)
  const platformHost = hostOf(gateway?.platformBaseUrl)
  const foreignGateway = Boolean(currentHost && platformHost && currentHost !== platformHost)
  const [gatewaySaved, setGatewaySaved] = useState('')
  const [gatewaySavedFailed, setGatewaySavedFailed] = useState(false)
  /** 表单动作的统一反馈：成功用弱化色，失败用告警色 */
  const noteGateway = (text: string, failed = false): void => {
    setGatewaySaved(text)
    setGatewaySavedFailed(failed)
  }
  const [applying, setApplying] = useState(false)
  const [applyMessage, setApplyMessage] = useState('')
  const [probing, setProbing] = useState(false)
  const [refetching, setRefetching] = useState(false)
  /** 每成功取回一次密钥就 +1：尾号没变时也能让模型面板丢掉旧的失败结论 */
  const [keyRevision, setKeyRevision] = useState(0)
  const [probe, setProbe] = useState<ProbeResult | null>(null)
  const [uninstalling, setUninstalling] = useState(false)
  const [uninstallMessage, setUninstallMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const [diagnosticsNote, setDiagnosticsNote] = useState('')
  /** 导出前的清单预览：确认后才会弹保存框 */
  const [diagnosticsPreview, setDiagnosticsPreview] = useState<DiagnosticsPreview | null>(null)
  /** 模型与密钥的高级项（地址/密钥/模型/保存/重新获取）默认收起 */
  const [advancedOpen, setAdvancedOpen] = useState(false)
  /** 用途偏好：决定「打开应用时写入哪个模型」 */
  const { modelPreference } = usePrefs()
  const [modelPreferenceSaved, setModelPreferenceSaved] = useState('')
  const [tutorialOpen, setTutorialOpen] = useState(false)
  const [rotateOpen, setRotateOpen] = useState(false)
  const [rotating, setRotating] = useState(false)
  /** 轮换结果：成功也要显示「哪些应用要重启」，失败更要写清状态 */
  const [rotateOutcome, setRotateOutcome] = useState<{
    ok: boolean
    keyLost?: boolean
    text: string
    needsRestart?: string[]
    failed?: Array<{ label: string; message: string }>
  } | null>(null)
  /** 最近一次导出：从 app.settings 读，导出成功后本地也更新一次，不必重进页面 */
  const [lastExport, setLastExport] = useState<{ at: string; path: string } | null>(null)

  // 真实数据：版本、设备编号、日志目录、自启状态；浏览器预览时退回 mock
  useEffect(() => {
    const api = window.onekit?.app
    if (!api) return

    void api
      .settings()
      .then((settings) => {
        setAutoStart(settings.autoStart)
        setInfo({
          version: settings.version,
          deviceId: settings.device.id,
          logDir: settings.logDir
        })
        if (settings.lastDiagnostics) setLastExport(settings.lastDiagnostics)
      })
      .catch((error: unknown) => console.warn('[renderer] read settings failed', error))
  }, [])

  // 提醒开关
  useEffect(() => {
    const api = window.onekit?.alerts
    if (!api) return
    void api
      .get()
      .then(({ enabled }) => setAlertsOn(enabled))
      .catch(() => undefined)
  }, [])

  // 全局接入默认值
  useEffect(() => {
    const api = window.onekit?.gateway
    if (!api) return

    void api
      .get()
      .then((value) => {
        setGateway(value)
        setGatewayForm({ baseUrl: value.baseUrl, token: '', model: value.model })
      })
      .catch(() => setGateway(null))
  }, [])

  // 版本感知：先取主进程已经查到的结果，再订阅后续的检查/下载事件
  useEffect(() => {
    const updateApi = window.onekit?.update
    if (!updateApi) return

    void updateApi
      .last()
      .then((last) => {
        if (last?.hasUpdate) setUpdate(last)
      })
      .catch((error: unknown) => console.warn('[renderer] read update state failed', error))

    return updateApi.onAvailable((result) => setUpdate(result))
  }, [])

  const checkNow = (): void => {
    const updateApi = window.onekit?.update
    if (!updateApi) {
      setCheckOk(false)
      setCheckMessage('浏览器预览环境不支持检查更新')
      return
    }
    setChecking(true)
    setCheckMessage('')
    void updateApi
      .check(true)
      .then((result) => {
        setUpdate(result.hasUpdate ? result : null)
        if (!result.ok) {
          setCheckOk(false)
          setCheckMessage(failureText(result))
        } else if (!result.hasUpdate) {
          setCheckOk(true)
          setCheckMessage('已是最新版本（刚刚检查）')
        } else if (!result.asset) {
          setCheckOk(false)
          setCheckMessage(failureText(result))
        } else {
          setCheckOk(true)
          setCheckMessage('')
        }
      })
      .catch((error: unknown) => {
        console.warn('[renderer] check update failed', error)
        setCheckOk(false)
        setCheckMessage(failureText({ ok: false }))
      })
      .finally(() => setChecking(false))
  }

  const handleAutoStart = (next: boolean): void => {
    setAutoStart(next)
    const api = window.onekit?.app
    if (!api) return
    void api
      .setAutoStart(next)
      .then((applied) => setAutoStart(applied))
      .catch(() => setAutoStart(!next))
  }

  /** 开关只影响「要不要发通知」，历史提醒记录保留（重开后当天仍不重复提醒） */
  const handleAlerts = (next: boolean): void => {
    setAlertsOn(next)
    const api = window.onekit?.alerts
    if (!api) return
    void api
      .setEnabled(next)
      .then(({ enabled }) => setAlertsOn(enabled))
      .catch(() => setAlertsOn(!next))
  }

  const handleOpenLogs = (): void => {
    const api = window.onekit?.app
    if (!api) {
      console.log('[renderer] open logs (no bridge)', info.logDir)
      return
    }
    void api.openLogs().catch((error: unknown) => console.warn('[renderer] open logs failed', error))
  }

  /**
   * 导出诊断包第一步：组装并预览清单，不落盘。
   *
   * 必须先让用户看到包里有什么再导出——诊断包会离开本机，
   * 只在保存成功后说「已保存」等于事后通知。
   */
  const handlePreviewDiagnostics = (): void => {
    const api = window.onekit?.app
    if (!api?.previewDiagnostics) {
      setDiagnosticsNote('浏览器预览不支持导出诊断包')
      return
    }
    setExporting(true)
    setDiagnosticsNote('')
    void api
      .previewDiagnostics()
      .then((result) => {
        if (!result.ok) {
          setDiagnosticsNote(failureText({ ok: false, code: result.code }))
          return
        }
        setDiagnosticsPreview({
          fileName: result.fileName ?? '',
          included: result.included ?? [],
          warnings: result.warnings ?? [],
          bytes: result.bytes ?? 0
        })
      })
      .catch((error: unknown) => {
        console.warn('[renderer] preview diagnostics failed', error)
        setDiagnosticsNote(failureText({ ok: false }))
      })
      .finally(() => setExporting(false))
  }

  /**
   * 第二步：用户确认清单后，弹保存框并落盘。
   * 主进程复用预览时组装好的包，不会因日志继续增长而变成另一个包。
   */
  const handleSaveDiagnostics = (): void => {
    const api = window.onekit?.app
    if (!api) return
    setExporting(true)
    void api
      .exportDiagnostics()
      .then((result) => {
        setDiagnosticsPreview(null)
        if (result.cancelled) return
        if (!result.ok) {
          setDiagnosticsNote(failureText({ ok: false, code: result.code }))
          return
        }
        const savedAt = result.path ?? result.fileName ?? ''
        setDiagnosticsNote(`已保存到 ${savedAt}`)
        setLastExport({ at: new Date().toISOString(), path: savedAt })
      })
      .catch((error: unknown) => {
        console.warn('[renderer] export diagnostics failed', error)
        setDiagnosticsNote(failureText({ ok: false }))
      })
      .finally(() => setExporting(false))
  }

  /**
   * 执行密钥轮换。
   *
   * 结果要分四种情况说清楚，不能只报「成功/失败」：
   *   1. 成功 + 有需重启的应用 → 明确列出应用名
   *   2. 成功 + 部分应用配置失败 → 说明哪些没写进去
   *   3. keyLost（已轮换但本机没存下）→ 旧 Key 已失效，必须重新登录
   *   4. 其它失败 → 原密钥仍然可用
   */
  const handleRotateKey = async (): Promise<void> => {
    const api = window.onekit?.auth
    if (!api?.rotateKey) {
      setRotateOpen(false)
      setRotateOutcome({ ok: false, text: '当前环境不支持重新生成密钥' })
      return
    }

    setRotating(true)
    setRotateOutcome(null)
    try {
      const result = await api.rotateKey()
      setRotateOpen(false)

      if (!result.ok) {
        // keyLost：已经轮换了，但本机没拿到新 Key —— 不能只说「失败」
        setRotateOutcome({
          ok: false,
          keyLost: result.keyLost,
          text: result.message ?? '重新生成没有成功'
        })
        return
      }

      const applied = result.applied ?? []
      const failed = result.failed ?? []
      const needsRestart = result.needsRestart ?? []

      const parts: string[] = [`已换成新密钥${result.hint ? `（尾号 ${result.hint}）` : ''}`]
      if (applied.length > 0) parts.push(`已更新 ${applied.length} 个应用的配置`)
      if (failed.length > 0) parts.push(`${failed.map((item) => item.label).join('、')} 没有更新成功`)

      setRotateOutcome({
        ok: true,
        text: parts.join('；'),
        needsRestart,
        failed
      })

      // 密钥换了：模型列表与探活结论都失效，刷新一次面板
      setKeyRevision((value) => value + 1)
      const next = await window.onekit?.gateway?.get()
      if (next) {
        setGateway(next)
        setGatewayForm({ baseUrl: next.baseUrl, token: '', model: next.model })
      }
    } catch (error) {
      console.warn('[renderer] rotate key failed', error)
      setRotateOpen(false)
      setRotateOutcome({ ok: false, text: failureText({ ok: false }) })
    } finally {
      setRotating(false)
    }
  }

  const handleQuit = (): void => {
    const api = window.onekit?.app
    if (api) {
      api.quit()
      return
    }
    navigate('/login', { state: { toast: '已退出。' } })
  }

  /** 首次点击只切到确认态，避免误触直接退出 */
  const requestLogout = (): void => {
    if (!confirmLogout) {
      setConfirmLogout(true)
      window.setTimeout(() => setConfirmLogout(false), 5000)
      return
    }
    setConfirmLogout(false)
    void handleLogout()
  }

  /** 退出 = 撤销各应用配置 + 清本地密钥 + 清令牌 */
  const handleLogout = async (): Promise<void> => {
    const auth = window.onekit?.auth
    let detail = ''

    if (auth) {
      try {
        const result = await auth.logout()
        const reverted = result.reverted?.length ?? 0
        const failed = result.failed?.length ?? 0
        if (reverted > 0) detail += `已恢复 ${reverted} 个应用的接入配置。`
        if (failed > 0) detail += `有 ${failed} 个应用恢复失败，请到对应详情页手动「恢复」。`
      } catch {
        console.warn('[renderer] logout failed')
      }
    }

    navigate('/login', {
      state: {
        toast: `已退出登录。${detail}本机保存的登录信息已清除。`
      }
    })
  }

  const handleCopyDeviceId = async () => {
    try {
      await navigator.clipboard.writeText(info.deviceId)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      console.log('[renderer] copy device id failed')
    }
  }

  /**
   * 卸载 Onekit：先把各应用的接入配置还原到接入前，再清密钥，最后拉起卸载程序。
   * 还原失败会中止（主进程把关），这里只负责把清单摊给用户看。
   */
  const handleUninstallCpilot = async (): Promise<void> => {
    const api = window.onekit?.app
    if (!api?.uninstall) {
      setUninstallMessage('浏览器预览环境不支持卸载')
      return
    }

    setUninstalling(true)
    try {
      const plan = await api.uninstallPlan()
      if (plan.corrupt) {
        setUninstallMessage('备份索引损坏，无法确认能安全还原，已中止。请先手动备份配置文件。')
        return
      }

      const list = plan.items
        .map((item) => `· ${item.label}${item.created ? '（配置文件是 Onekit 新建的，将一并删除）' : ''}`)
        .join('\n')
      const text = plan.items.length
        ? `卸载前会先把这些应用的配置还原到接入之前：\n\n${list}\n\n随后删除本地保存的密钥，并启动卸载程序。继续？`
        : '当前没有需要还原的接入配置。\n\n将删除本地保存的密钥，并启动卸载程序。继续？'

      if (!window.confirm(text)) {
        setUninstallMessage('已取消卸载。')
        return
      }

      const result = await api.uninstall()
      setUninstallMessage(outcomeText(result, '卸载程序已启动，应用即将退出'))
    } catch (error) {
      console.warn('[renderer] uninstall failed', error)
      setUninstallMessage(failureText({ ok: false }))
    } finally {
      setUninstalling(false)
    }
  }

  /** 保存网关地址 / 模型；密钥留空表示沿用本地保管的那一把 */
  const handleSaveGateway = async (): Promise<void> => {
    const api = window.onekit?.gateway
    if (!api) {
      noteGateway('浏览器预览环境不支持保存')
      return
    }
    try {
      const next = await api.save({
        baseUrl: gatewayForm.baseUrl,
        model: gatewayForm.model,
        token: gatewayForm.token || undefined
      })
      setGateway(next)
      setGatewayForm({ baseUrl: next.baseUrl, token: '', model: next.model })
      noteGateway('已保存')
      window.setTimeout(() => setGatewaySaved(''), 2500)
    } catch (error) {
      console.warn('[renderer] save gateway failed', error)
      noteGateway(failureText({ ok: false }), true)
    }
  }
  /** 用途偏好：只落偏好，不碰已装应用（改写要用户自己点「应用生效」） */
  const handleSaveModelPreference = async (id: ModelPreferenceId): Promise<void> => {
    const api = window.onekit?.prefs
    if (!api) {
      setModelPreferenceSaved('浏览器预览环境不支持保存偏好')
      return
    }
    try {
      await api.setModelPreference({ id, source: 'settings' })
      notifyPrefsChanged()
      setModelPreferenceSaved('偏好已保存。已接入的应用不会自动改写；需要时点下面的「应用生效」。')
    } catch (error) {
      console.warn('[renderer] save model preference failed', error)
      setModelPreferenceSaved('偏好没保存成功，请稍后重试。')
    }
  }


  /**
   * 把当前配置应用到本机检测到的 agent：逐个走 writeAccess，
   * 与详情页手工接入同一条路径（备份 + 回读校验），卸载时才能按备份还原。
   */
  const handleApplyToAgents = async (): Promise<void> => {
    const gatewayApi = window.onekit?.gateway
    if (!gatewayApi) {
      setApplyMessage('浏览器预览环境不支持应用到本机应用')
      return
    }
    if (!gatewayForm.baseUrl.trim()) {
      setApplyMessage('配置还没准备好，请先完成初始化配置')
      return
    }

    setApplying(true)
    setApplyMessage('')
    try {
      const saved = await gatewayApi.save({
        baseUrl: gatewayForm.baseUrl,
        model: gatewayForm.model,
        token: gatewayForm.token || undefined
      })
      setGateway(saved)
      setGatewayForm({ baseUrl: saved.baseUrl, token: '', model: saved.model })

      const confirmed = window.confirm(
        '将把当前配置写入本机已安装的应用（含默认模型）。\n\n原配置会自动备份，卸载 Onekit 时恢复。继续？'
      )
      if (!confirmed) {
        setApplyMessage('已取消')
        return
      }

      const result = await applyToInstalledAgents(true)
      const restartHint =
        result.needsRestart.length > 0
          ? ` 需要重启才生效：${result.needsRestart.join('、')}（在应用详情页点「重启应用」）。`
          : ''
      setApplyMessage(
        (result.failed.length === 0
          ? result.message
          : `${result.message}：${result.failed
              .map((item) => `${item.label}（${failureText(item)}）`)
              .join('；')}`) + restartHint
      )
    } catch (error) {
      console.warn('[renderer] apply to agents failed', error)
      setApplyMessage(failureText({ ok: false }))
    } finally {
      setApplying(false)
    }
  }

  /** 探活：空密钥时主进程会回退到本地保管的密钥 */
  const handleProbeGateway = async (): Promise<void> => {
    const api = window.onekit?.local
    if (!api) return
    setProbing(true)
    setProbe(null)
    try {
      setProbe(
        await api.probe({ baseUrl: gatewayForm.baseUrl, token: gatewayForm.token })
      )
    } finally {
      setProbing(false)
    }
  }

  /**
   * 从平台重新取一次主 Key（忽略本地已保存的那把）。
   * 场景：本地密钥被清掉、或怀疑本地密钥与账户不一致时，不必退出登录。
   */
  const handleRefetchKey = async (): Promise<void> => {
    const api = window.onekit?.auth
    if (!api) {
      noteGateway('浏览器预览环境不支持')
      return
    }
    setRefetching(true)
    try {
      const result = await api.provisionKey({ force: true })
      if (!result.ok) {
        noteGateway(failureText(result), true)
        return
      }
      noteGateway(
        !result.hint
          ? '已取回'
          : result.changed === false
            ? `平台返回的仍是同一把（尾号 ${result.hint}），已重新写入本地`
            : `已取回 · 尾号 ${result.hint}`
      )

      setKeyRevision((value) => value + 1)

      const next = await window.onekit?.gateway?.get()
      if (next) {
        setGateway(next)
        setGatewayForm({ baseUrl: next.baseUrl, token: '', model: next.model })
      }

      // 拿新密钥立刻验一次：否则面板上的红色结论还是上一次的，用户会以为没生效
      const local = window.onekit?.local
      if (local && next) {
        setProbing(true)
        setProbe(null)
        try {
          setProbe(await local.probe({ baseUrl: next.baseUrl, token: '' }))
        } finally {
          setProbing(false)
        }
      }
    } catch (error) {
      console.warn('[renderer] refetch key failed', error)
      noteGateway(failureText({ ok: false }), true)
    } finally {
      setRefetching(false)
    }
  }

  return (
    <PageShell>
      <PageBody>
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.01em] text-ink">设置</h1>

        {/* 账号 */}
        <section className="mt-8">
          <SectionTitle>账号</SectionTitle>
          <Card className="mt-3 divide-y divide-line-soft px-5">
            <Row
              title={accountIsPhone ? '手机号' : '邮箱'}
              value={
                <span
                  className="max-w-[280px] truncate text-[13px] text-muted"
                  title={account ?? ''}
                >
                  {account ? (accountIsPhone ? formatPhoneAccount(account) : account) : '—'}
                </span>
              }
            >
              <Button variant="outline" size="sm" onClick={requestLogout}>
                {confirmLogout ? '确认退出？' : '退出登录'}
              </Button>
            </Row>
          </Card>
        </section>

        {/* 外观 */}
        <section className="mt-8">
          <SectionTitle>外观</SectionTitle>
          <Card className="mt-3 divide-y divide-line-soft px-5">
            <Row
              title="主题"
              desc={
                theme === 'system'
                  ? `跟随系统，当前为${resolvedTheme === 'dark' ? '深色' : '浅色'}`
                  : `已固定为${theme === 'dark' ? '深色' : '浅色'}，不随系统变化`
              }
            >
              <Segmented
                options={THEME_OPTIONS}
                value={theme}
                onChange={(next) => void setPreference(next)}
              />
            </Row>
            {themeError && <p className="py-4 text-[12px] text-danger">{themeError}</p>}
          </Card>
        </section>

        {/* 通知 */}
        <section className="mt-8">
          <SectionTitle>通知</SectionTitle>
          <Card className="mt-3 divide-y divide-line-soft px-5">
            <Row
              title="余额与用量提醒"
              desc={`余额低于 ${ALERT_THRESHOLDS.balance} 积分、预计不足 ${ALERT_THRESHOLDS.daysLeft} 天，或本月额度用掉 ${Math.round(
                ALERT_THRESHOLDS.budgetRatio * 100
              )}% 时发一条系统通知；同一情况每天最多一次。`}
            >
              <Toggle on={alertsOn} onChange={handleAlerts} label="余额与用量提醒" />
            </Row>
          </Card>
        </section>

        {/* 本产品：版本、自启、托盘说明 */}
        <section className="mt-8">
          <SectionTitle>{BRAND.product}</SectionTitle>
          <Card className="mt-3 divide-y divide-line-soft px-5">
            {/* 版本与两个入口放同一行：左边读信息，右边做动作，比上下堆两行清爽 */}
            <Row
              title="版本"
              value={
                <span className="truncate font-mono text-[12px] text-muted">{info.version}</span>
              }
            >
              <TextButton variant="quietSoft" onClick={() => setChangelogOpen(true)}>
                更新日志
              </TextButton>
              {hasUpdate ? (
                <TextButton variant="warnSoft" onClick={() => setDialogOpen(true)}>
                  <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden="true" />
                  更新至 <span className="font-mono">{update?.release?.version}</span>
                </TextButton>
              ) : (
                <TextButton variant="quietSoft" onClick={checkNow} disabled={checking}>
                  {checking ? '检查中…' : '检查更新'}
                </TextButton>
              )}
              {checkMessage && (
                <span className={`text-[12px] ${checkOk ? 'text-muted-2' : 'text-danger'}`}>
                  {checkMessage}
                </span>
              )}
            </Row>

            <Row title="开机时自动启动" desc="启动后只显示在系统托盘，不打开主窗口">
              <Toggle on={autoStart} onChange={handleAutoStart} label="开机时自动启动" />
            </Row>

            <Row
              title="重新运行初始化"
              desc="重新检查本机、补装缺失的应用，再登录一次。已装好的应用不会重复下载。"
            >
              <Button size="sm" variant="outline" onClick={() => navigate('/welcome')}>
                重新运行
              </Button>
            </Row>

            <div className="py-4">
              <p className="rounded-[10px] border border-line/70 bg-soft px-4 py-3 text-[13px] leading-[1.7] text-muted">
                关闭主窗口后，{BRAND.product} 将最小化到系统托盘并继续运行。如需完全退出，请点下方「退出
                {BRAND.product}」，或右键点击系统托盘图标后选择「退出 {BRAND.product}」。
              </p>
            </div>
          </Card>
        </section>

        {/* 模型与密钥：所有应用接入时的默认值 */}
        <section className="mt-8">
          <SectionTitle>模型与密钥</SectionTitle>
          <Card className="mt-3 px-5 py-4">
            <p className="max-w-[660px] text-[13px] leading-[1.75] text-muted">
              安装时已自动配置好，一般不需要修改。密钥用系统密钥库加密保存在本机，界面只显示后四位。
            </p>

            {/*
              用途偏好常显：它决定「打开应用时写入哪个模型」，是用户能理解、也最可能想改的一项。
              地址/密钥/模型名才是排障才会碰的东西，继续收在「高级」里。
            */}
            <div className="mt-4 border-t border-line-soft pt-4">
              <div className="text-[13px] font-medium text-ink">你主要用 AI 做什么</div>
              <p className="mt-1.5 max-w-[660px] text-[12px] leading-[1.65] text-muted">
                按用途挑默认模型，写入 Claude Code、ChatGPT、CallFans Lite
                这类需要填模型的应用。已接入的应用不会自动改写，需要时点下面的「应用生效」。
              </p>
              <div className="mt-3">
                <Segmented<ModelPreferenceId | ''>
                  // 没选过时不高亮任何一项：预选「通用对话」会谎报用户的选择
                  value={modelPreference?.id ?? ''}
                  onChange={(value) => {
                    if (value) void handleSaveModelPreference(value)
                  }}
                  options={[
                    { value: 'coding', label: '写代码' },
                    { value: 'general', label: '通用对话' },
                    { value: 'fast', label: '快、便宜优先' }
                  ]}
                />
              </div>
              <p className="mt-2 text-[12px] leading-[1.65] text-muted">
                {modelPreferenceSaved ||
                  (modelPreference
                    ? '改完点「应用生效」才会写入已装的应用。'
                    : '还没选过；选一个之后，打开应用时就会按它挑模型。')}
              </p>
            </div>

            {/*
              地址/密钥/模型是排障才会碰的东西，收进「高级」。
              之前四个按钮和三个字段平铺，普通用户看到密钥输入框会以为要自己填。
            */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={() => void handleApplyToAgents()}
                disabled={applying}
              >
                {applying ? '正在应用…' : '应用生效'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleProbeGateway()}
                disabled={probing}
              >
                {probing ? '检测中…' : '测试连接'}
              </Button>
              <TextButton
                variant="quietSoft"
                onClick={() => setAdvancedOpen((prev) => !prev)}
              >
                {advancedOpen ? '收起高级设置' : '高级设置'}
              </TextButton>
              {gatewaySaved && (
                <span
                  className={`basis-full text-[12px] leading-[1.65] ${
                    gatewaySavedFailed ? 'text-danger' : 'text-muted'
                  }`}
                >
                  {gatewaySaved}
                </span>
              )}
            </div>

            <p className="mt-2 text-[11px] leading-[1.7] text-muted-2">
              「应用生效」会把当前配置写入本机已安装的应用；原配置自动备份，卸载 Onekit
              时按备份还原。
            </p>

            {applyMessage && (
              <p className="mt-1.5 text-[12px] leading-[1.7] text-ink-2">{applyMessage}</p>
            )}

            {probe && (
              <p className={`mt-2 text-[12px] ${probe.ok ? 'text-teal' : 'text-danger'}`}>
                {probe.ok ? '连接正常' : failureText(probe)}
                {probe.latencyMs !== undefined ? ` · ${probe.latencyMs}ms` : ''}
                {probe.modelCount !== undefined ? ` · ${probe.modelCount} 个模型` : ''}
                {!probe.ok && probe.target ? ` · 请求地址 ${probe.target}` : ''}
              </p>
            )}

            {advancedOpen && (
              <div className="mt-4 border-t border-line-soft pt-4">
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="block text-[12px] text-muted sm:col-span-2">
                    服务地址
                    <Input
                      className="mt-1 h-10 text-[13px]"
                      placeholder="由平台自动填写，一般不用改"
                      value={gatewayForm.baseUrl}
                      onChange={(event) =>
                        setGatewayForm((prev) => ({ ...prev, baseUrl: event.target.value }))
                      }
                    />
                  </label>
                  {foreignGateway && (
                    // 独立成一行（grid item）：放在 label 里会贴着下一个字段，读起来像挤在一起
                    <p className="text-[12px] leading-[1.7] text-muted sm:col-span-2">
                      这不是平台网关。平台签发的密钥只对平台网关有效，用第三方网关请填它自己的密钥。
                    </p>
                  )}
                  <label className="block text-[12px] text-muted">
                    密钥
                    <Input
                      className="mt-1 h-10 text-[13px]"
                      type="password"
                      placeholder={
                        gateway?.hasKey
                          ? `已保存 · 后四位 ${gateway?.keyTail ?? ''}，留空则沿用`
                          : '请先完成登录，或在此填写'
                      }
                      value={gatewayForm.token}
                      onChange={(event) =>
                        setGatewayForm((prev) => ({ ...prev, token: event.target.value }))
                      }
                    />
                  </label>
                  <ModelPicker
                    label="默认模型"
                    value={gatewayForm.model}
                    onChange={(model) => setGatewayForm((prev) => ({ ...prev, model }))}
                    baseUrl={gatewayForm.baseUrl}
                    token={gatewayForm.token}
                    hint="可以从列表里选，也可以直接填写模型名"
                    resetSignal={`${gatewayForm.baseUrl}|${keyRevision}`}
                  />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => void handleSaveGateway()}>
                    保存
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleRefetchKey()}
                    disabled={refetching}
                  >
                    {refetching ? '取回中…' : '从平台重新获取密钥'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRotateOutcome(null)
                      setRotateOpen(true)
                    }}
                    disabled={rotating}
                  >
                    重新生成密钥
                  </Button>
                </div>

                <p className="mt-2 text-[11px] leading-[1.7] text-muted-2">
                  「从平台重新获取密钥」只是把现有密钥再取一次；要换掉旧密钥请用「重新生成密钥」——
                  旧密钥会立即失效，各应用配置会自动更新，正在运行的应用需要重启。
                </p>

                {rotateOutcome && (
                  <div
                    className={`mt-3 rounded-[8px] border px-3 py-2.5 text-[12px] leading-[1.7] ${
                      rotateOutcome.keyLost
                        ? 'border-danger-line bg-danger-soft text-danger'
                        : rotateOutcome.ok
                          ? 'border-line bg-soft text-ink-2'
                          : 'border-warn-line bg-warn-soft text-warn'
                    }`}
                  >
                    <div>{rotateOutcome.text}</div>
                    {rotateOutcome.needsRestart && rotateOutcome.needsRestart.length > 0 && (
                      <div className="mt-1">
                        需要重启才能生效：{rotateOutcome.needsRestart.join('、')}
                      </div>
                    )}
                    {rotateOutcome.failed && rotateOutcome.failed.length > 0 && (
                      <div className="mt-1">
                        {rotateOutcome.failed.map((item) => `${item.label}：${item.message}`).join('；')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>
        </section>

        {/* 帮助 */}
        <section className="mt-8">
          <SectionTitle>帮助</SectionTitle>
          <Card className="mt-3 divide-y divide-line-soft px-5">
            <Row title="使用教程" desc="四步用起来：检测本机 → 装应用 → 登录 → 应用生效。">
              <Button variant="outline" size="sm" onClick={() => setTutorialOpen(true)}>
                查看教程
              </Button>
            </Row>
            <Row
              title="导出诊断包"
              desc="遇到装不上、配置不生效这类问题，导出后发给管理员即可。导出前会先列出包内文件，确认后再保存。"
            >
              <Button
                variant="outline"
                size="sm"
                onClick={handlePreviewDiagnostics}
                disabled={exporting}
              >
                {exporting ? '正在整理…' : '导出诊断包'}
              </Button>
            </Row>
            {diagnosticsNote && (
              <p className="break-all py-3 text-[12px] leading-[1.7] text-muted">{diagnosticsNote}</p>
            )}
            {lastExport && (
              <Row
                title="最近一次导出"
                value={
                  <span className="text-[12px] text-muted-2">
                    {new Date(lastExport.at).toLocaleString('zh-CN', {
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </span>
                }
              />
            )}
            <Row title="日志" desc="遇到问题时，把日志文件夹发给管理员即可，里面有排查所需的全部信息。">
              <Button variant="outline" size="sm" onClick={handleOpenLogs}>
                打开日志文件夹
              </Button>
            </Row>
          </Card>
        </section>

        {/* 隐私与数据 */}
        <section className="mt-8">
          <SectionTitle>隐私与数据</SectionTitle>
          <Card className="mt-3 divide-y divide-line-soft px-5">
            <Block title="发送的内容">
              登录时向平台提交账号与密码（由平台登录页处理，本工具不经手密码）。登录后向平台读取账号信息、余额与用量，并在首次登录时请求平台签发一把本机专用密钥。
              安装、配置、打开应用都在本机完成，不上传本机文件、系统信息或操作记录。
            </Block>
            <Block title="本地保存的内容">
              设备编号、外观与偏好、网关地址与默认模型、加密后的密钥（由系统密钥库保护）、配置备份、按天日志、下载过的安装包。
              全部位于本机用户目录。卸载 {BRAND.product} 会删除密钥、登录状态与网关配置；设备编号、日志与配置备份会保留，便于排查与人工回滚，可自行删除。
            </Block>
            <Block title="保留期限">
              本机文件保存在你自己的电脑上，随时可以手动删除。平台侧的账号与用量记录按平台规则保留；如需删除，请将下方的设备编号提供给客服。
            </Block>

            <Row
              title="设备编号"
              desc="联系客服或申请删除数据时提供"
              value={
                <span className="max-w-[280px] truncate font-mono text-[12px] text-muted">
                  {info.deviceId}
                </span>
              }
            >
              <Button variant="outline" size="sm" onClick={handleCopyDeviceId}>
                {copied ? '已复制' : '复制'}
              </Button>
            </Row>
          </Card>
        </section>

        {/* 卸载：不可逆操作单独成卡，和普通设置拉开距离 */}
        <section className="mt-8">
          <SectionTitle>卸载</SectionTitle>
          <Card className="mt-3 divide-y divide-line-soft px-5">
            <div className="py-4">
              <p className="max-w-[660px] text-[13px] leading-[1.75] text-muted">
                如果只想卸载某个应用，请到左侧对应的应用页面操作。这里用于卸载 {BRAND.product}
                ：会先把本机配置恢复到安装{BRAND.product} 之前的样子，再清除保存的密钥，最后启动卸载程序。任一还原失败都会中止卸载。
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => void handleUninstallCpilot()}
                  disabled={uninstalling}
                >
                  {uninstalling ? '正在还原并卸载…' : `卸载 ${BRAND.product}…`}
                </Button>
                {uninstallMessage && (
                  <span className="text-[12px] text-muted">{uninstallMessage}</span>
                )}
              </div>
            </div>
          </Card>
        </section>

        {/* 关于：纯说明不包卡片，免得整页变成一排盒子 */}
        <section className="mt-8">
          <SectionTitle>关于</SectionTitle>
          <div className="mt-3">
            <p className="max-w-[660px] text-[13px] leading-[1.75] text-muted">
              {BRAND.product} 由 {BRAND.platformName} 提供，用于在本机检测、安装并管理
              Claude、ChatGPT、Claude Code、DeepSeek 与 Loop 桌面应用。
            </p>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 -ml-2 px-2 text-[12px] text-muted hover:text-ink"
              onClick={handleQuit}
            >
              退出 {BRAND.product}
            </Button>
          </div>
        </section>

        <div className="h-10" />
      </PageBody>

      {dialogOpen && update && <UpdateDialog result={update} onClose={() => setDialogOpen(false)} />}
      {changelogOpen && <ChangelogDialog entries={CHANGELOG} onClose={() => setChangelogOpen(false)} />}
      {tutorialOpen && <TutorialDialog onClose={() => setTutorialOpen(false)} />}
      {diagnosticsPreview && (
        <DiagnosticsPreviewDialog
          preview={diagnosticsPreview}
          busy={exporting}
          onCancel={() => setDiagnosticsPreview(null)}
          onConfirm={handleSaveDiagnostics}
        />
      )}
      {rotateOpen && (
        <RotateKeyDialog
          keyTail={gateway?.keyTail}
          busy={rotating}
          onCancel={() => setRotateOpen(false)}
          onConfirm={() => void handleRotateKey()}
        />
      )}
    </PageShell>
  )
}
