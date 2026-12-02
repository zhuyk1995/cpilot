import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { GatewaySettings, ProbeResult } from '@shared/local'
import type { ThemePreference } from '@shared/appearance'
import type { UpdateCheckResult } from '@shared/update'
import { PageShell } from '../components/layout/PageShell'
import { ChangelogDialog } from '../components/settings/ReleaseNotes'
import { UpdateDialog } from '../components/settings/UpdateDialog'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { ModelPicker } from '../components/ui/ModelPicker'
import { Segmented } from '../components/ui/Segmented'
import { Toggle } from '../components/ui/Toggle'
import { BRAND } from '../brand'
import { CHANGELOG } from '../data/changelog'
import { device } from '../data/mock'
import { applyToInstalledAgents } from '../lib/applyAll'
import { useAppearance } from '../lib/appearance'
import { useProfile } from '../lib/useProfile'

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' }
]

function Row({
  label,
  children,
  className = ''
}: {
  label: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={`flex items-center justify-between gap-6 py-3.5 first:pt-0 last:pb-0 ${className}`}
    >
      <span className="shrink-0 text-[13px] leading-6 text-muted">{label}</span>
      <div className="min-w-0 flex-1 text-right text-[13px] leading-6 text-ink-2">{children}</div>
    </div>
  )
}

function Paragraph({ children }: { children: React.ReactNode }) {
  return <div className="text-[13px] leading-[1.75] text-muted">{children}</div>
}

export function SettingsPage() {
  const navigate = useNavigate()
  const [autoStart, setAutoStart] = useState(true)
  const [copied, setCopied] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [info, setInfo] = useState({ version: '—', deviceId: device.id, logDir: '' })
  const { profile } = useProfile()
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
  const hasUpdate = Boolean(update?.hasUpdate)

  /** 全局接入默认值：地址 / 模型 / 密钥尾号；密钥明文永不回传 */
  const [gateway, setGateway] = useState<GatewaySettings | null>(null)
  const [gatewayForm, setGatewayForm] = useState({ baseUrl: '', token: '', model: '' })
  const [gatewaySaved, setGatewaySaved] = useState('')
  const [applying, setApplying] = useState(false)
  const [applyMessage, setApplyMessage] = useState('')
  const [probing, setProbing] = useState(false)
  const [probe, setProbe] = useState<ProbeResult | null>(null)
  const [uninstalling, setUninstalling] = useState(false)
  const [uninstallMessage, setUninstallMessage] = useState('')

  // 真实数据：版本、设备编号、日志目录、自启状态；浏览器预览时退回 mock
  useEffect(() => {
    const api = window.cpilot?.app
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
      })
      .catch((error: unknown) => console.warn('[renderer] read settings failed', error))
  }, [])

  // 全局接入默认值
  useEffect(() => {
    const api = window.cpilot?.gateway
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
    const updateApi = window.cpilot?.update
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
    const updateApi = window.cpilot?.update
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
          setCheckMessage(result.message ?? '检查更新失败，请稍后重试')
        } else if (!result.hasUpdate) {
          setCheckOk(true)
          setCheckMessage('已是最新版本（刚刚检查）')
        } else if (!result.asset) {
          setCheckOk(false)
          setCheckMessage(result.message ?? '新版本还没有可用的安装包')
        } else {
          setCheckOk(true)
          setCheckMessage('')
        }
      })
      .catch((error: unknown) => {
        setCheckOk(false)
        setCheckMessage(error instanceof Error ? error.message : '检查更新失败，请稍后重试')
      })
      .finally(() => setChecking(false))
  }

  const handleAutoStart = (next: boolean): void => {
    setAutoStart(next)
    const api = window.cpilot?.app
    if (!api) return
    void api
      .setAutoStart(next)
      .then((applied) => setAutoStart(applied))
      .catch(() => setAutoStart(!next))
  }

  const handleOpenLogs = (): void => {
    const api = window.cpilot?.app
    if (!api) {
      console.log('[renderer] open logs (no bridge)', info.logDir)
      return
    }
    void api.openLogs().catch((error: unknown) => console.warn('[renderer] open logs failed', error))
  }

  const handleQuit = (): void => {
    const api = window.cpilot?.app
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
    const auth = window.cpilot?.auth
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
   * 卸载 CPilot：先把各应用的接入配置还原到接入前，再清密钥，最后拉起卸载程序。
   * 还原失败会中止（主进程把关），这里只负责把清单摊给用户看。
   */
  const handleUninstallCpilot = async (): Promise<void> => {
    const api = window.cpilot?.app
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
        .map((item) => `· ${item.label}${item.created ? '（配置文件是 CPilot 新建的，将一并删除）' : ''}`)
        .join('\n')
      const text = plan.items.length
        ? `卸载前会先把这些应用的配置还原到接入之前：\n\n${list}\n\n随后删除本地保存的密钥，并启动卸载程序。继续？`
        : '当前没有需要还原的接入配置。\n\n将删除本地保存的密钥，并启动卸载程序。继续？'

      if (!window.confirm(text)) {
        setUninstallMessage('已取消卸载。')
        return
      }

      const result = await api.uninstall()
      setUninstallMessage(result.message ?? (result.ok ? '卸载程序已启动，应用即将退出' : '卸载失败'))
    } catch (error) {
      setUninstallMessage(error instanceof Error ? error.message : '卸载失败')
    } finally {
      setUninstalling(false)
    }
  }

  /** 保存网关地址 / 模型；密钥留空表示沿用本地保管的那一把 */
  const handleSaveGateway = async (): Promise<void> => {
    const api = window.cpilot?.gateway
    if (!api) {
      setGatewaySaved('浏览器预览环境不支持保存')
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
      setGatewaySaved('已保存')
      window.setTimeout(() => setGatewaySaved(''), 2500)
    } catch (error) {
      setGatewaySaved(error instanceof Error ? error.message : '保存失败')
    }
  }

  /**
   * 把当前配置应用到本机检测到的 agent：逐个走 writeAccess，
   * 与详情页手工接入同一条路径（备份 + 回读校验），卸载时才能按备份还原。
   */
  const handleApplyToAgents = async (): Promise<void> => {
    const gatewayApi = window.cpilot?.gateway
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
        '将把当前配置写入本机已安装的应用。\n\n原配置会自动备份，卸载 CPilot 时恢复。继续？'
      )
      if (!confirmed) {
        setApplyMessage('已取消')
        return
      }

      const result = await applyToInstalledAgents(true)
      setApplyMessage(
        result.failed.length === 0
          ? result.message
          : `${result.message}：${result.failed.map((item) => `${item.label}（${item.message}）`).join('；')}`
      )
    } catch (error) {
      setApplyMessage(error instanceof Error ? error.message : '应用失败')
    } finally {
      setApplying(false)
    }
  }

  /** 探活：空密钥时主进程会回退到本地保管的密钥 */
  const handleProbeGateway = async (): Promise<void> => {
    const api = window.cpilot?.local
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

  return (
    <PageShell>
      {/* 内容列居中：窗口拉宽时左右留白对称，而不是全贴在左边 */}
      <div className="mx-auto w-full max-w-[760px]">
        <h1 className="text-[26px] font-bold leading-tight tracking-[-0.01em] text-ink">设置</h1>

      {/* 账号 */}
      <section className="mt-7 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">账号</h2>
        <Card className="mt-3 divide-y divide-line px-5">
          <Row label="邮箱">
            <div className="flex items-center justify-end gap-4">
              <span className="truncate">{profile?.email ?? '—'}</span>
              <Button variant="outline" size="sm" onClick={requestLogout}>
                {confirmLogout ? '确认退出？' : '退出登录'}
              </Button>
            </div>
          </Row>
        </Card>
      </section>

      {/* 外观：三档，切换即时生效并记住 */}
      <section className="mt-9 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">外观</h2>
        <Card className="mt-3 divide-y divide-line px-5">
          <Row label="主题">
            <div className="flex flex-col items-end gap-1.5">
              <Segmented
                options={THEME_OPTIONS}
                value={theme}
                onChange={(next) => void setPreference(next)}
              />
              <span className="text-[12px] text-muted-2">
                {theme === 'system'
                  ? `跟随系统，当前为${resolvedTheme === 'dark' ? '深色' : '浅色'}`
                  : `已固定为${theme === 'dark' ? '深色' : '浅色'}，不随系统变化`}
              </span>
              {themeError && <span className="text-[12px] text-danger">{themeError}</span>}
            </div>
          </Row>
          <div className="py-3.5">
            <p className="text-[12px] leading-relaxed text-muted">
              深色适合在编辑器、终端旁边长时间使用；界面颜色与窗口底色会一起切换，并记住到下次启动。
            </p>
          </div>
        </Card>
      </section>

      {/* 本产品：版本、自启、托盘说明 */}
      <section className="mt-9 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">{BRAND.product}</h2>
        <Card className="mt-3 divide-y divide-line px-5">
          <Row label="版本">
            <div className="flex flex-col items-end gap-1">
              <div className="flex items-center justify-end gap-2">
                <span className="font-mono text-[12px]">{info.version}</span>
                <button
                  type="button"
                  onClick={() => setChangelogOpen(true)}
                  className="text-[12px] text-muted underline decoration-line underline-offset-2 transition-opacity hover:text-ink-2"
                >
                  更新日志
                </button>
                {hasUpdate ? (
                  <button
                    type="button"
                    onClick={() => setDialogOpen(true)}
                    className="text-[12px] text-danger underline decoration-danger/40 underline-offset-2 transition-opacity hover:opacity-70"
                  >
                    更新至 {update?.release?.version}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={checkNow}
                    disabled={checking}
                    className="text-[12px] text-muted underline decoration-line underline-offset-2 transition-opacity hover:text-ink-2 disabled:opacity-50"
                  >
                    {checking ? '检查中…' : '检查更新'}
                  </button>
                )}
              </div>
              {checkMessage && (
                <span className={`text-[12px] ${checkOk ? 'text-muted-2' : 'text-danger'}`}>
                  {checkMessage}
                </span>
              )}
            </div>
          </Row>
          <Row label="开机时自动启动">
            <div className="flex flex-col items-end gap-1">
              <Toggle on={autoStart} onChange={handleAutoStart} label="开机时自动启动" />
              <span className="text-[12px] text-muted-2">启动后只显示在系统托盘，不打开主窗口。</span>
            </div>
          </Row>
          <div className="py-3.5">
            <p className="rounded-[10px] bg-soft px-3.5 py-3 text-[12px] leading-relaxed text-muted">
              关闭主窗口后，{BRAND.product} 将最小化到系统托盘并继续运行。如需完全退出，请点击页面底部的「退出
              {BRAND.product}」，或右键点击系统托盘图标后选择「退出 {BRAND.product}」。
            </p>
          </div>
        </Card>
      </section>

      {/* 模型与密钥：所有应用接入时的默认值 */}
      <section className="mt-9 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">模型与密钥</h2>
        <Card className="mt-3 px-5 py-4">
          <p className="text-[13px] leading-[1.75] text-muted">
            安装时已自动配置好，一般不需要修改。密钥用系统密钥库加密保存在本机，界面只显示后四位。
          </p>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            <label className="block text-[13px] text-muted sm:col-span-2">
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
            <label className="block text-[13px] text-muted">
              密钥
              <Input
                className="mt-1 h-10 text-[13px]"
                type="password"
                placeholder={
                  gateway?.hasKey
                    ? `已保存 · 后四位 ${gateway.keyTail ?? ''}，留空则沿用`
                    : '请先完成登录，或在此填写'
                }
                value={gatewayForm.token}
                onChange={(event) => setGatewayForm((prev) => ({ ...prev, token: event.target.value }))}
              />
            </label>
            <ModelPicker
              label="默认模型"
              value={gatewayForm.model}
              onChange={(model) => setGatewayForm((prev) => ({ ...prev, model }))}
              baseUrl={gatewayForm.baseUrl}
              token={gatewayForm.token}
              hint="可以从列表里选，也可以直接填写模型名"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void handleProbeGateway()} disabled={probing}>
              {probing ? '检测中…' : '测试连接'}
            </Button>
            <Button size="sm" onClick={() => void handleSaveGateway()}>
              保存
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleApplyToAgents()}
              disabled={applying}
            >
              {applying ? '正在应用…' : '应用生效'}
            </Button>
            {gatewaySaved && <span className="text-[12px] text-muted">{gatewaySaved}</span>}
          </div>

          <p className="mt-2 text-[12px] leading-[1.7] text-muted-2">
            「应用生效」会把上面的配置写入本机已安装的应用；原配置自动备份，卸载 CPilot 时按备份还原。
          </p>

          {applyMessage && (
            <p className="mt-1.5 text-[12px] leading-[1.7] text-ink-2">{applyMessage}</p>
          )}

          {probe && (
            <p className={`mt-2 text-[12px] ${probe.ok ? 'text-teal' : 'text-danger'}`}>
              {probe.message}
              {probe.latencyMs !== undefined ? ` · ${probe.latencyMs}ms` : ''}
              {probe.modelCount !== undefined ? ` · ${probe.modelCount} 个模型` : ''}
            </p>
          )}
        </Card>
      </section>

      {/* 帮助 */}
      <section className="mt-9 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">帮助</h2>
        <div className="mt-3">
          <p className="text-[13px] leading-[1.75] text-muted">
            遇到问题时，把日志文件夹发给管理员即可，里面有排查所需的全部信息。
          </p>
          <div className="mt-3">
            <Button variant="outline" size="sm" onClick={handleOpenLogs}>
              打开日志文件夹
            </Button>
          </div>
        </div>
      </section>

      {/* 隐私与数据 */}
      <section className="mt-9 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">隐私与数据</h2>
        <Card className="mt-3 divide-y divide-line px-5">
          <Row label="发送的内容">
            <Paragraph>
              定期向平台发送运行情况（{BRAND.product} 与各应用版本、安装结果、系统与硬件概况、网络情况、杀毒软件名称、登录方式、各应用所用密钥的平台编号和尾号 4
              位；使用平台账号登录时还包括账号邮箱）和使用事件（安装到哪一步、点击了哪个按钮）。安装出错、手动上传或客服请求时，还会上传诊断信息（日志、检测结果和配置摘要）。
            </Paragraph>
          </Row>
          <Row label="不包含的内容">
            <Paragraph>
              不包含密码、对话内容和文件。密钥只保留首尾几位，路径中的用户名会被替换。
            </Paragraph>
          </Row>
          <Row label="保留期限">
            <Paragraph>
              运行情况、使用事件和诊断信息最多保留 90 天；设备编号和最近一次运行情况保留到申请删除为止。卸载
              {BRAND.product} 30 天后，账号邮箱将被删除。如需删除数据，请将下方的设备编号提供给客服。
            </Paragraph>
          </Row>

          <div className="py-3.5">
            <div className="flex items-start justify-between gap-6">
              <span className="shrink-0 text-[13px] text-muted">设备编号</span>
              <div className="flex min-w-0 items-center justify-end gap-3">
                <span className="truncate font-mono text-[12px] text-ink-2">{info.deviceId}</span>
                <Button variant="outline" size="sm" onClick={handleCopyDeviceId}>
                  {copied ? '已复制' : '复制'}
                </Button>
              </div>
            </div>
            <p className="mt-1 text-right text-[12px] text-muted-2">联系客服或申请删除数据时提供</p>
          </div>

          <Row label="最近一次上传诊断信息">
            <span className="text-muted-2">暂无记录</span>
          </Row>
        </Card>
      </section>

      {/* 卸载 */}
      <section className="mt-9 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">卸载</h2>
        <div className="mt-3">
          <p className="text-[13px] leading-[1.75] text-muted">
            如果只想卸载某个应用，请到左侧对应的应用页面操作。这里用于卸载 {BRAND.product}：会先把本机配置恢复到安装
            {BRAND.product} 之前的样子，再清除保存的密钥，最后启动卸载程序。任一还原失败都会中止卸载。
          </p>
          <div className="mt-3 flex items-center gap-3">
            <Button
              variant="danger"
              size="sm"
              onClick={() => void handleUninstallCpilot()}
              disabled={uninstalling}
            >
              {uninstalling ? '正在还原并卸载…' : `卸载 ${BRAND.product}…`}
            </Button>
            {uninstallMessage && <span className="text-[12px] text-muted">{uninstallMessage}</span>}
          </div>
        </div>
      </section>

      {/* 关于 */}
      <section className="mt-9 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">关于</h2>
        <div className="mt-3">
          <p className="text-[13px] leading-[1.75] text-muted">
            {BRAND.product} 由 {BRAND.platformName} 提供，用于在本机检测、安装并管理
            Claude、ChatGPT、Claude Code、DeepSeek 与 Loop 桌面应用。
          </p>
          <div className="mt-3">
            <Button variant="outline" size="sm" onClick={handleQuit}>
              退出 {BRAND.product}
            </Button>
          </div>
        </div>
      </section>

      <div className="h-10" />
      </div>

      {dialogOpen && update && <UpdateDialog result={update} onClose={() => setDialogOpen(false)} />}
      {changelogOpen && <ChangelogDialog entries={CHANGELOG} onClose={() => setChangelogOpen(false)} />}
    </PageShell>
  )
}
