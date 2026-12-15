import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { TitleBar } from '../components/layout/TitleBar'
import { AppGlyph } from '../components/ui/AppGlyph'
import { Button, TextButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ProductMark } from '../components/ui/ProductMark'
import { Toast } from '../components/ui/Toast'
import { BRAND } from '../brand'
import { apps as APP_LIST } from '../data/mock'
import { failureText } from '../lib/error-copy'
import { useLocalDetect } from '../lib/useLocalDetect'

interface LoginLocationState {
  toast?: string
}

/** 图标行最多显示几个：再多就换成一个「+N」，否则在 470px 里会挤成一条色带 */
const MAX_GLYPHS = 4

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const toastMessage = (location.state as LoginLocationState | null)?.toast

  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  /** 提示对应的错误码：端口占用的补充说明靠它判断，不靠匹配文案 */
  const [noticeCode, setNoticeCode] = useState<string | undefined>()
  const [toastVisible, setToastVisible] = useState(Boolean(toastMessage))

  /**
   * 登录页要回答的第一个问题是「这东西要对我电脑做什么」。
   * 所以图标行不是装饰：显示的就是本机真实检测到的应用，一个都没检测到时整行不出现，
   * 不能摆一排「看起来支持」的图标骗人。
   */
  const { apps: localApps, loading: detecting } = useLocalDetect()

  const installed = useMemo(
    () => APP_LIST.filter((app) => localApps?.[app.id]?.installed),
    [localApps]
  )
  const shown = installed.slice(0, MAX_GLYPHS)
  const remaining = installed.length - shown.length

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

      {/*
        居中单列：登录页只做一件事，把它放在视口正中，视线不用左右找。
        内容可能超出矮窗口（最小高度 700），所以整列可滚动，而不是被裁掉。
      */}
      <div className="login-backdrop flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-8 pt-6 pb-10">
        <div className="my-auto w-full max-w-[470px]">
          <div className="flex items-center justify-center gap-2.5">
            <ProductMark size={19} />
            <span className="text-[15px] font-semibold tracking-tight text-ink">
              {BRAND.product}
            </span>
          </div>

          <h1 className="mt-7 text-center text-[38px] leading-[1.16] font-bold tracking-[-0.028em] text-ink">
            登录一次
            <br />
            <span className="text-orange">本机应用全部就绪</span>
          </h1>

          {/*
            两句话各自成行：中文没有空格可断，交给浏览器自动折行会把「密钥」拆到两行
            （实测在 420px 下断成「…写入网关地址与密 / 钥。」）。分行是排版，不是语义。
          */}
          <p className="mx-auto mt-4 max-w-[440px] text-center text-[13px] leading-[1.75] text-muted">
            <span className="block">自动识别已安装的 Claude、ChatGPT、Claude Code</span>
            <span className="block">写入网关地址与密钥，不需要改文件，也不需要自己填</span>
          </p>

          {shown.length > 0 && (
            <div className="mt-8 flex items-center justify-center gap-3">
              {shown.map((app) => (
                <AppGlyph key={app.id} id={app.id} size={44} icon={localApps?.[app.id]?.icon} />
              ))}
              {remaining > 0 && (
                <span className="grid h-[44px] place-items-center rounded-[11px] bg-soft px-2.5 text-[12px] font-medium text-muted-2">
                  +{remaining}
                </span>
              )}
            </div>
          )}

          <Card className="mt-9 rounded-panel border-line-soft px-7 py-6 shadow-float">
            <h2 className="text-[15px] font-semibold tracking-tight text-ink">
              登录 {BRAND.platformName} 账号
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-[1.7] text-muted">
              将在浏览器中打开平台账号中心，授权完成后自动返回。
            </p>

            <Button type="button" className="mt-5 w-full" onClick={handleLogin} disabled={pending}>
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

            <p className="mt-4 text-[11.5px] leading-[1.7] text-muted-2">
              <span className="block">登录由 {BRAND.platformName} 账号中心完成，本应用不接触您的密码。</span>
              <span className="block">没有账号请联系管理员开通。</span>
            </p>
          </Card>

          {/*
            状态行只在有内容时出现：检测中不写「0 个应用」——那既像失败，又会被当成
            「一个都没装」；真的没装时给一句可执行的说明。
          */}
          <div className="mt-6 flex items-center justify-center gap-1.5 text-[11.5px] text-muted-2">
            {detecting && !localApps ? (
              <span>正在检测本机已安装的应用…</span>
            ) : installed.length > 0 ? (
              <>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal" aria-hidden="true" />
                <span>本机已检测到 {installed.length} 个应用</span>
              </>
            ) : (
              <span>本机暂未检测到已安装的应用，登录后可在概览里安装</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
