import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArchDiagram } from '../components/login/ArchDiagram'
import { TitleBar } from '../components/layout/TitleBar'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Toast } from '../components/ui/Toast'
import { BRAND } from '../brand'

interface LoginLocationState {
  toast?: string
}

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const toastMessage = (location.state as LoginLocationState | null)?.toast

  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [toastVisible, setToastVisible] = useState(Boolean(toastMessage))

  useEffect(() => {
    if (!toastVisible) return
    const timer = window.setTimeout(() => setToastVisible(false), 4000)
    return () => window.clearTimeout(timer)
  }, [toastVisible])

  // 登录结果由主进程回推：成功自动进主界面，失败就地提示
  useEffect(() => {
    const api = window.cpilot?.auth
    if (!api) return

    const unsubscribe = api.onResult((result) => {
      setPending(false)
      if (result.ok) {
        navigate('/overview', { state: { toast: '登录成功。' } })
        return
      }
      if (result.code === 'cancelled') {
        setNotice('已取消登录。')
        return
      }
      setNotice(result.message ?? '登录未完成')
    })

    return unsubscribe
  }, [navigate])

  const handleLogin = async (): Promise<void> => {
    const api = window.cpilot?.auth
    if (!api) {
      // 浏览器预览环境没有主进程桥接，直接进主界面
      navigate('/overview')
      return
    }

    setPending(true)
    setNotice(null)
    try {
      const result = await api.start()
      if (result.ok) {
        setNotice('已在浏览器打开登录页，完成授权后会自动返回。')
        return
      }
      // 端口占用 / 已在登录中：立即回到可操作状态
      setPending(false)
      setNotice(result.message ?? '登录暂不可用')
    } catch (error) {
      setPending(false)
      setNotice(`登录失败：${String(error)}`)
    }
  }

  const handleCancel = (): void => {
    void window.cpilot?.auth?.cancel().catch(() => undefined)
    setPending(false)
    setNotice('已取消登录。')
  }

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <TitleBar />
      {toastVisible && toastMessage ? <Toast message={toastMessage} /> : null}

      <div className="flex min-h-0 flex-1 items-center gap-10 pl-[72px] pr-16 pb-12">
        <section className="flex min-w-0 flex-1 flex-col justify-center">
          <ArchDiagram />

          <p className="mt-6 text-[11px] font-medium tracking-[0.2em] text-muted-2">
            CLAUDE · CHATGPT · CLAUDE CODE
          </p>

          <h1 className="mt-5 text-[48px] font-extrabold leading-[1.07] tracking-[-0.02em] text-ink">
            一次登录，
            <br />
            完成全部应用的
            <br />
            安装与配置
          </h1>

          <p className="mt-7 max-w-[430px] text-[14px] leading-[1.9] text-muted">
            {BRAND.product} 将安装您选择的 Claude、ChatGPT 与 Claude Code，下载 Cowork
            文件，并在您的 {BRAND.platformName} 账号下创建专用密钥。安装完成后，可在此查看余额与用量。
          </p>
        </section>

        <section className="w-[432px] shrink-0">
          <Card className="rounded-panel px-8 py-9 shadow-float">
            <h2 className="text-[20px] font-bold tracking-tight">
              登录 {BRAND.platformName} 账号
            </h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
              将打开浏览器跳转到平台账号中心完成登录。
            </p>

            <Button
              type="button"
              className="mt-8 w-full font-semibold"
              onClick={handleLogin}
              disabled={pending}
            >
              {pending ? '等待浏览器完成授权…' : '在浏览器中登录'}
            </Button>

            {pending && (
              <button
                type="button"
                onClick={handleCancel}
                className="mt-3 w-full text-[12px] text-muted transition-colors hover:text-ink-2"
              >
                取消登录
              </button>
            )}

            {notice && (
              <p className="mt-4 rounded-[10px] bg-[#FBF1EC] px-3.5 py-3 text-[12px] leading-relaxed text-[#8A4A22]">
                {notice}
              </p>
            )}

            <p className="mt-4 text-[12px] leading-relaxed text-muted-2">
              登录由平台账号中心（{BRAND.platformDomain}）完成，本应用不接触您的密码。不登录也可以在本机完成应用接入，只是看不到余额与用量。
            </p>

            <div className="mt-6 space-y-1.5 text-center text-[12px] text-muted">
              <div>
                <button
                  type="button"
                  onClick={() => console.log('[renderer] api key login requested')}
                  className="underline underline-offset-2 transition-colors hover:text-ink"
                >
                  使用 API 密钥登录
                </button>
              </div>
              <div>
                没有账号或忘记密码？{' '}
                <button
                  type="button"
                  onClick={() => console.log('[renderer] open platform website', BRAND.platformDomain)}
                  className="font-medium text-ink-2 underline underline-offset-2 transition-colors hover:text-ink"
                >
                  前往平台官网
                </button>
              </div>
            </div>
          </Card>
        </section>
      </div>
    </div>
  )
}