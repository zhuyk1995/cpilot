import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { PageShell } from '../components/layout/PageShell'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Toggle } from '../components/ui/Toggle'
import { BRAND } from '../brand'
import { device, diagnostics, release } from '../data/mock'
import { useProfile } from '../lib/useProfile'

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
    <div className={`flex items-start justify-between gap-6 py-3.5 first:pt-0 last:pb-0 ${className}`}>
      <span className="shrink-0 text-[13px] text-muted">{label}</span>
      <div className="min-w-0 flex-1 text-right text-[13px] text-ink-2">{children}</div>
    </div>
  )
}

function Paragraph({ children }: { children: React.ReactNode }) {
  return <div className="text-[12px] leading-relaxed text-muted">{children}</div>
}

export function SettingsPage() {
  const navigate = useNavigate()
  const [autoStart, setAutoStart] = useState(true)
  const [copied, setCopied] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [info, setInfo] = useState({ version: release.current, deviceId: device.id, logDir: '' })
  const { profile } = useProfile()

  const hasUpdate = release.latest !== info.version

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
        toast: `已退出登录。${detail}本地专用密钥已删除；如需撤销平台侧密钥，请到官网操作。`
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

  return (
    <PageShell>
      <h1 className="text-[30px] font-bold tracking-[-0.01em] text-ink">设置</h1>

      {/* 账号 */}
      <section className="mt-7 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">账号</h2>
        <Card className="mt-3 divide-y divide-[#EFE9DF] px-5">
          <Row label="邮箱">
            <div className="flex items-center justify-end gap-4">
              <span className="truncate">{profile?.email ?? '—'}</span>
              <Button variant="outline" size="sm" onClick={requestLogout}>
                {confirmLogout ? '确认退出？' : '退出登录'}
              </Button>
            </div>
          </Row>
          <Row label="平台">
            {BRAND.platformName} · {BRAND.platformDomain}
          </Row>
        </Card>
      </section>

      {/* AI Pilot */}
      <section className="mt-8 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">{BRAND.product}</h2>
        <Card className="mt-3 divide-y divide-[#EFE9DF] px-5">
          <Row label="版本">
            <div className="flex items-center justify-end gap-2">
              <span className="font-mono text-[12px]">{info.version}</span>
              {hasUpdate && (
                <button
                  type="button"
                  onClick={() => console.log('[renderer] check update')}
                  className="text-[12px] text-[#C0392B] underline decoration-[#C0392B]/40 underline-offset-2 transition-opacity hover:opacity-70"
                >
                  更新至 {release.latest}
                </button>
              )}
            </div>
          </Row>
          <Row label="开机时自动启动">
            <div className="flex flex-col items-end gap-1">
              <Toggle on={autoStart} onChange={handleAutoStart} label="开机时自动启动" />
              <span className="text-[11px] text-muted-2">启动后只显示在系统托盘，不打开主窗口。</span>
            </div>
          </Row>
          <div className="py-3.5">
            <p className="rounded-[10px] bg-[#F7F3EB] px-3.5 py-3 text-[12px] leading-relaxed text-muted">
              关闭主窗口后，{BRAND.product} 将最小化到系统托盘并继续运行。如需完全退出，请点击页面底部的「退出
              {BRAND.product}」，或右键点击系统托盘图标后选择「退出 {BRAND.product}」。
            </p>
          </div>
        </Card>
      </section>

      {/* 帮助 */}
      <section className="mt-8 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">帮助</h2>
        <Card className="mt-3 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => console.log('[renderer] open guide')}>
              查看使用教程
            </Button>
            <Button variant="outline" size="sm" onClick={() => console.log('[renderer] upload diagnostics')}>
              上传诊断信息
            </Button>
            <Button variant="outline" size="sm" onClick={handleOpenLogs}>
              打开日志文件夹
            </Button>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-muted-2">
            遇到问题时，请点击「上传诊断信息」，然后将页面显示的诊断编号提供给客服。诊断信息不包含您的密码，密钥只保留首尾几位。
          </p>
        </Card>
      </section>

      {/* 隐私与数据 */}
      <section className="mt-8 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">隐私与数据</h2>
        <Card className="mt-3 divide-y divide-[#EFE9DF] px-5">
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
            <p className="mt-1 text-right text-[11px] text-muted-2">联系客服或申请删除数据时提供</p>
          </div>

          <Row label="最近一次上传诊断信息">
            <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1">
              <span>
                {diagnostics.lastUploadedAt} · {diagnostics.lastUploadKind}
              </span>
              <span className="text-[12px] text-muted">
                诊断编号 <span className="font-mono">{diagnostics.lastUploadId}</span>
              </span>
            </div>
          </Row>

          <div className="py-3.5">
            <button
              type="button"
              onClick={() => console.log('[renderer] open privacy policy')}
              className="flex items-center gap-1 text-[12px] text-ink-2 transition-opacity hover:opacity-70"
            >
              查看隐私说明
              <ExternalLink size={12} strokeWidth={2} />
            </button>
          </div>
        </Card>
      </section>

      {/* 卸载 */}
      <section className="mt-8 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">卸载</h2>
        <Card className="mt-3 px-5 py-4">
          <p className="text-[12px] leading-relaxed text-muted">
            如果只想卸载某个应用，或关闭中文界面、删除 Cowork
            文件，请到左侧对应的应用页面操作。这里用于卸载 {BRAND.product}，卸载时可以选择同时移除它安装的应用和接入配置。
          </p>
          <div className="mt-3">
            <Button variant="danger" size="sm" onClick={() => console.log('[renderer] uninstall')}>
              卸载 {BRAND.product}…
            </Button>
          </div>
        </Card>
      </section>

      {/* 关于 */}
      <section className="mt-8 max-w-[760px]">
        <h2 className="text-[15px] font-semibold text-ink">关于</h2>
        <Card className="mt-3 px-5 py-4">
          <p className="text-[12px] leading-relaxed text-muted">
            {BRAND.product} 由 {BRAND.platformName} 提供，用于安装和配置 Claude、ChatGPT 与 Claude
            Code。账号、充值与客服请访问平台官网。
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              iconRight={<ExternalLink size={12} strokeWidth={2} />}
              onClick={() => console.log('[renderer] open website')}
            >
              访问平台官网
            </Button>
            <Button variant="ghost" size="sm" onClick={handleQuit}>
              退出 {BRAND.product}
            </Button>
          </div>
        </Card>
      </section>

      <div className="h-10" />
    </PageShell>
  )
}
