import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { ArchDiagram } from '../components/login/ArchDiagram'
import { TitleBar } from '../components/layout/TitleBar'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Toast } from '../components/ui/Toast'
import { BRAND } from '../brand'
import { account } from '../data/mock'

interface LoginLocationState {
  toast?: string
}

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const toastMessage = (location.state as LoginLocationState | null)?.toast

  const [email, setEmail] = useState(account.email)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [toastVisible, setToastVisible] = useState(Boolean(toastMessage))

  useEffect(() => {
    if (!toastVisible) return
    const timer = window.setTimeout(() => setToastVisible(false), 4000)
    return () => window.clearTimeout(timer)
  }, [toastVisible])

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    console.log('[renderer] login submitted', { email })
    navigate('/overview')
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

          <h1 className="mt-5 text-[54px] font-extrabold leading-[1.07] tracking-[-0.02em] text-ink">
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
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
              请使用 {BRAND.platformDomain} 的注册邮箱和密码登录。
            </p>

            <form className="mt-8" onSubmit={handleSubmit}>
              <div>
                <label htmlFor="email" className="text-[13px] font-semibold text-ink-2">
                  邮箱
                </label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  autoFocus
                  className="mt-2"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>

              <div className="mt-5">
                <label htmlFor="password" className="text-[13px] font-semibold text-ink-2">
                  密码
                </label>
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="mt-2"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  rightSlot={
                    <button
                      type="button"
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      onClick={() => setShowPassword((value) => !value)}
                      className="grid h-8 w-8 place-items-center rounded-full text-muted-2 transition-colors hover:text-ink-2"
                    >
                      {showPassword ? <EyeOff size={16} strokeWidth={1.7} /> : <Eye size={16} strokeWidth={1.7} />}
                    </button>
                  }
                />
              </div>

              <Button type="submit" className="mt-7 w-full font-semibold">
                登录
              </Button>
            </form>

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