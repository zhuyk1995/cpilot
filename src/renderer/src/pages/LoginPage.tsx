import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArchDiagram } from '../components/login/ArchDiagram'
import { TitleBar } from '../components/layout/TitleBar'
import { Button, TextButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Toast } from '../components/ui/Toast'
import { BRAND } from '../brand'
import { failureText } from '../lib/error-copy'

interface LoginLocationState {
  toast?: string
}

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const toastMessage = (location.state as LoginLocationState | null)?.toast

  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  /** 提示对应的错误码：端口占用的补充说明靠它判断，不靠匹配文案 */
  const [noticeCode, setNoticeCode] = useState<string | undefined>()
  const [toastVisible, setToastVisible] = useState(Boolean(toastMessage))

  useEffect(() => {
    if (!toastVisible) return
    const timer = window.setTimeout(() => setToastVisible(false), 4000)
    return () => window.clearTimeout(timer)
  }, [toastVisible])

  // 登录结果由主进程回推：成功自动进主界面，失败就地提示
  useEffect(() => {
    const api = window.onekit?.auth
    if (!api) return

    const unsubscribe = api.onResult((result) => {
      setPending(false)
      if (result.ok) {
        navigate('/overview', { state: { toast: '登录成功。' } })
        return
      }
      setNotice(failureText(result))
      setNoticeCode(result.code)
    })

    return unsubscribe
  }, [navigate])

  const handleLogin = async (): Promise<void> => {
    const api = window.onekit?.auth
    if (!api) {
      // 浏览器预览环境没有主进程桥接，直接进主界面
      navigate('/overview')
      return
    }

    setPending(true)
    setNotice(null)
    setNoticeCode(undefined)
    try {
      const result = await api.start()
      if (result.ok) {
        setNotice('已在浏览器打开登录页，完成授权后会自动返回。')
        return
      }
      // 端口占用 / 已在登录中：立即回到可操作状态，主按钮变成「重试登录」
      setPending(false)
      setNotice(failureText(result))
      setNoticeCode(result.code)
    } catch (error) {
      console.warn('[renderer] login start failed', error)
      setPending(false)
      setNotice(failureText({ ok: false }))
    }
  }

  /**
   * 重新唤起浏览器：有进行中的流程就重开同一个授权页（state/nonce 不变），
   * 没有就起一轮新的——用户关掉浏览器后不必去猜「要不要先取消」。
   */
  const handleReopen = async (): Promise<void> => {
    const api = window.onekit?.auth
    if (!api) return
    try {
      const result = await api.reopen()
      if (result.ok) {
        setPending(true)
        setNotice('已在浏览器重新打开登录页，完成授权后会自动返回。')
        setNoticeCode(undefined)
        return
      }
      setPending(false)
      setNotice(failureText(result))
      setNoticeCode(result.code)
    } catch (error) {
      console.warn('[renderer] login reopen failed', error)
      setNotice(failureText({ ok: false }))
    }
  }

  const handleCancel = (): void => {
    void window.onekit?.auth?.cancel().catch(() => undefined)
    setPending(false)
    setNotice('已取消登录。')
    setNoticeCode(undefined)
  }

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <TitleBar />
      {toastVisible && toastMessage ? <Toast message={toastMessage} /> : null}

      <div className="flex min-h-0 flex-1 items-center gap-12 px-14 pb-10">
        <section className="flex min-w-0 flex-1 flex-col justify-center">
          <ArchDiagram />

          <p className="mt-7 text-[11px] font-medium tracking-[0.2em] text-muted-2">
            LOOP · AIGC STUDIO · CHATGPT · LITE
          </p>

          <h1 className="mt-5 text-[40px] font-bold leading-[1.14] tracking-[-0.02em] text-ink">
            一次登录，
            <br />
            全部应用
            <br />
            直接可用
          </h1>

          <p className="mt-6 max-w-[420px] text-[13px] leading-[1.85] text-muted">
            本机已安装的应用，登录后自动完成全部配置。不需要改文件、不需要填密钥，打开就能用。
          </p>
        </section>

        <section className="w-[400px] shrink-0">
          <Card className="rounded-panel px-7 py-8 shadow-float">
            <h2 className="text-[16px] font-semibold tracking-tight">
              登录 {BRAND.platformName} 账号
            </h2>
            <p className="mt-1.5 text-[12px] leading-[1.7] text-muted">
              将打开浏览器跳转到平台账号中心完成登录。
            </p>

            <Button
              type="button"
              className="mt-6 w-full"
              onClick={handleLogin}
              disabled={pending}
            >
              {pending ? '等待浏览器完成授权…' : notice ? '重试登录' : '在浏览器中登录'}
            </Button>

            {/*
              浏览器被关掉后没有重开手段的话，用户只能反复点主按钮；
              主按钮在 pending 时保持禁用（避免重复发起新流程），重开走这里。
            */}
            {pending && (
              <div className="mt-3 flex items-center justify-center gap-4">
                <TextButton variant="quiet" onClick={handleReopen}>
                  重新唤起浏览器
                </TextButton>
                <TextButton variant="quiet" onClick={handleCancel}>
                  取消登录
                </TextButton>
              </div>
            )}

            {notice && (
              <div className="mt-4 rounded-[10px] bg-warn-soft px-3.5 py-3">
                <p className="text-[12px] leading-relaxed text-warn">{notice}</p>
                {!pending && noticeCode === 'port_unavailable' && (
                  <p className="mt-1.5 text-[12px] leading-relaxed text-warn">
                    如果反复失败，请关闭其它正在运行的 Onekit 窗口后再试。
                  </p>
                )}
              </div>
            )}

            <p className="mt-4 text-[12px] leading-[1.7] text-muted-2">
              登录由 {BRAND.platformName} 账号中心完成，本应用不接触您的密码。没有账号请联系管理员开通。
            </p>
          </Card>
        </section>
      </div>
    </div>
  )
}
