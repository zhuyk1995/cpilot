import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowRight, Check, ExternalLink, Loader2, LogIn } from 'lucide-react'
import {
  DEFAULT_MODEL_PREFERENCE,
  WRITABLE_MODEL_TARGETS,
  type ModelPreferenceId
} from '@shared/model-preset'
import { useNavigate } from 'react-router-dom'
import type { InstallerInfo, LocalTargetId } from '@shared/local'
import { AppGlyph } from '../components/ui/AppGlyph'
import { Button, TextButton } from '../components/ui/Button'
import { ProductMark } from '../components/ui/ProductMark'
import { Card } from '../components/ui/Card'
import { ProgressBar } from '../components/ui/ProgressBar'
import { BRAND } from '../brand'
import { apps as APP_LIST } from '../data/mock'
import { cn } from '../lib/format'
import { useInstallProgress } from '../lib/installStore'
import { failureText } from '../lib/error-copy'
import { useAuthStatus } from '../lib/useAuthStatus'
import { useBatchInstall } from '../lib/useBatchInstall'
import { useLocalDetect } from '../lib/useLocalDetect'
import { usePrefs } from '../lib/usePrefs'

/**
 * 首次启动向导：检查本机 → 勾选应用 → 真下载安装 → 选用途偏好 → 登录。
 *
 * 设计前提是「用户不懂配置」：
 * 能自动装的默认勾好，不能自动装的明确写「需要你手动装」并给一个按钮，
 * 全程只有两个必点动作（下一步、登录）。登录后打开应用时才写配置（会先问一次）。
 *
 * 偏好这一屏是可选的：一个会消费模型的应用都没装时直接跳过，
 * 免得为一段用不上的设置多要一次点击。
 */
type Step = 'scan' | 'pick' | 'install' | 'preference' | 'login'

const STEP_TITLE: Record<Step, string> = {
  scan: '正在检查这台电脑',
  pick: '选择要用的应用',
  install: '正在准备应用',
  preference: '你主要用 AI 做什么',
  login: `登录 ${BRAND.platformName}`
}

const STEP_HINT: Record<Step, string> = {
  scan: '看看已经装了哪些、还缺哪些，几秒钟就好。',
  pick: '默认已经帮你选好，不想用的取消勾选即可。',
  install: '装好后打开应用时会先问你确认，中途可以跳过。',
  preference: '选一次，帮需要填模型的应用挑好默认值；以后可以在设置里改。',
  login: '登录后会在打开应用时问一次确认，之后直接可用。'
}

const STEP_ORDER: Step[] = ['scan', 'pick', 'install', 'preference', 'login']

/** 三张可选卡片：标题是用户的说法，说明里讲清代价 */
const PREFERENCE_OPTIONS: Array<{
  id: ModelPreferenceId
  title: string
  desc: string
}> = [
  { id: 'coding', title: '写代码 / 改代码', desc: '日常用 Claude Code 这类工具写代码' },
  { id: 'general', title: '通用对话 / 办公', desc: '写文档、问问题、处理资料' },
  { id: 'fast', title: '快、便宜优先', desc: '响应快、消耗低，复杂任务可能差一点' }
]

function Dot({ index, current }: { index: number; current: number }) {
  const done = index < current
  const active = index === current
  return (
    <span
      className={cn(
        'h-1.5 rounded-full transition-all',
        active ? 'w-6 bg-ink' : done ? 'w-1.5 bg-ink/40' : 'w-1.5 bg-line'
      )}
    />
  )
}

/** 单行应用：左侧图标与名字，右侧状态或勾选 */
function AppRow({
  id,
  name,
  right,
  picked,
  onToggle
}: {
  id: (typeof APP_LIST)[number]['id']
  name: string
  right: ReactNode
  picked?: boolean
  onToggle?: () => void
}) {
  const interactive = Boolean(onToggle)
  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onToggle}
      onKeyDown={(event) => {
        if (interactive && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          onToggle?.()
        }
      }}
      className={cn(
        'flex items-center gap-3 rounded-xl px-3 py-3 transition-colors',
        interactive && 'cursor-pointer hover:bg-hover'
      )}
    >
      <AppGlyph id={id} size={34} />
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{name}</span>
      <div className="flex w-[152px] shrink-0 items-center justify-end gap-1.5 whitespace-nowrap">{right}</div>
      {interactive ? (
        <span
          className={cn(
            'grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[6px] border transition-colors',
            picked ? 'border-ink bg-ink text-canvas' : 'border-line bg-card'
          )}
        >
          {picked && <Check size={12} strokeWidth={3} />}
        </span>
      ) : (
        <span className="h-[18px] w-[18px] shrink-0" />
      )}
    </div>
  )
}

export function WelcomePage() {
  const navigate = useNavigate()
  const { apps, loading, redetect } = useLocalDetect()
  const auth = useAuthStatus()
  const { modelPreference, ready: prefsReady } = usePrefs()

  const [step, setStep] = useState<Step>('scan')
  const [installers, setInstallers] = useState<Record<string, InstallerInfo | null>>({})
  const [picked, setPicked] = useState<LocalTargetId[]>([])
  const [pickedReady, setPickedReady] = useState(false)
  const [loginPending, setLoginPending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [preference, setPreference] = useState<ModelPreferenceId>(DEFAULT_MODEL_PREFERENCE)
  /** 已有偏好时不要用默认值把它顶掉：预选必须是用户上次选的那个 */
  const prefSynced = useRef(false)
  const [savingPreference, setSavingPreference] = useState(false)
  /** 偏好屏只该记一次「看到了」：重渲染不该重复追加日志 */
  const exposedRef = useRef(false)

  // 逐个问主进程「这个应用有没有可直链下载的安装包」
  useEffect(() => {
    let alive = true
    const api = window.onekit?.local
    if (!api) {
      setInstallers({})
      return
    }
    void Promise.all(
      APP_LIST.map(async (app) => {
        try {
          const info = await api.installer(app.id)
          return [app.id, info] as const
        } catch {
          return [app.id, null] as const
        }
      })
    ).then((entries) => {
      if (!alive) return
      const next: Record<string, InstallerInfo | null> = {}
      for (const [id, info] of entries) next[id] = info ?? null
      setInstallers(next)
    })
    return () => {
      alive = false
    }
  }, [])

  const installedCount = useMemo(
    () => APP_LIST.filter((app) => apps?.[app.id]?.installed).length,
    [apps]
  )

  /** 默认勾选：没装 + 有直链，两个条件都满足才勾——勾了装不了等于骗人 */
  useEffect(() => {
    if (pickedReady || loading) return
    const ready = APP_LIST.filter(
      (app) => !apps?.[app.id]?.installed && installers[app.id]?.hasDirectDownload
    )
    setPicked(ready.map((app) => app.id))
    setPickedReady(true)
  }, [apps, installers, loading, pickedReady])

  // 检查完成就自动进下一步，少点一次「继续」
  useEffect(() => {
    if (step !== 'scan' || loading || !pickedReady) return
    const timer = window.setTimeout(() => setStep('pick'), 900)
    return () => window.clearTimeout(timer)
  }, [step, loading, pickedReady])

  /**
   * 有会消费模型的目标已装好，才值得问「你主要用 AI 做什么」；
   * 一个都没有时这一步纯属浪费一次点击，直接从 install 跳到 login。
   */
  const writableInstalled = useMemo(
    () => WRITABLE_MODEL_TARGETS.filter((id) => apps?.[id]?.installed).length,
    [apps]
  )

  /**
   * 只在该问的时候问：已经选过偏好（含老用户由配置推断出来的）就不再展示，
   * 否则向导会把一个用户早就定好的选择重置成默认值。
   */
  const needsPreferenceStep = writableInstalled > 0 && prefsReady && !modelPreference

  // 已有偏好：把选择同步成他原来的那个，万一后面又走到这一屏也不会被改掉
  useEffect(() => {
    if (prefSynced.current || !prefsReady || !modelPreference) return
    prefSynced.current = true
    setPreference(modelPreference.id)
  }, [prefsReady, modelPreference])

  const nextAfterInstall = needsPreferenceStep ? 'preference' : 'login'

  const install = useBatchInstall(() => {
    redetect(true)
    setStep(nextAfterInstall)
  })

  const finish = useCallback(
    (to: string) => {
      void window.onekit?.onboarding?.complete().catch(() => undefined)
      // 向导一路走到主界面：概览那三步清单已经没东西可指了，一并记完，
      // 免得刚走完向导又弹一张「首次设置」清单
      if (to === '/overview') {
        void window.onekit?.checklist?.complete().catch(() => undefined)
      }
      navigate(to)
    },
    [navigate]
  )

  const toggle = (id: LocalTargetId): void => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const failedCount = Object.values(install.items).filter((item) => item.state === 'failed').length

  /**
   * 可自动安装 / 需手动安装的分组。
   * 按钮文案必须由这两组算出来：之前固定写「一键安装 N 个应用」，N 只是可直链的数量，
   * 用户会以为六个应用都能一键装完，装到一半发现剩下四个要自己去官网，落差比不做向导还大。
   */
  const installable = useMemo(
    () =>
      APP_LIST.filter(
        (app) => !apps?.[app.id]?.installed && installers[app.id]?.hasDirectDownload
      ),
    [apps, installers]
  )
  const manual = useMemo(
    () =>
      APP_LIST.filter(
        (app) => !apps?.[app.id]?.installed && !installers[app.id]?.hasDirectDownload
      ),
    [apps, installers]
  )
  const pickedNames = installable.filter((app) => picked.includes(app.id)).map((app) => app.name)

  /** 2 个以内列名字，更多就报数量——按钮上堆六个应用名会撑成两行 */
  const installLabel = (() => {
    if (picked.length === 0) return '跳过安装'
    if (pickedNames.length <= 2) return `安装 ${pickedNames.join(' 与 ')}`
    return `一键安装 ${picked.length} 个应用`
  })()
  const handleLogin = (): void => {
    const api = window.onekit?.auth
    if (!api) {
      finish('/overview')
      return
    }
    setLoginPending(true)
    setNotice(null)
    void api
      .start()
      .then((result) => {
        if (!result.ok) setNotice(failureText(result))
        setLoginPending(false)
      })
      .catch((error) => {
        console.warn('[renderer] login start failed', error)
        setNotice(failureText({ ok: false }))
        setLoginPending(false)
      })
  }

  /** 偏好屏第一次出现时记一条「看到了」：用来判断这一步到底有没有被展示过 */
  useEffect(() => {
    if (step !== 'preference' || exposedRef.current) return
    exposedRef.current = true
    void window.onekit?.prefs?.logModelPref({ event: 'exposed' }).catch(() => undefined)
  }, [step])

  const handleSavePreference = async (): Promise<void> => {
    const api = window.onekit?.prefs
    if (!api) {
      setStep('login')
      return
    }
    setSavingPreference(true)
    try {
      await api.setModelPreference({ id: preference, source: 'onboarding' })
    } catch (error) {
      console.warn('[renderer] save model preference failed', error)
    } finally {
      setSavingPreference(false)
      setStep('login')
    }
  }

  const handleSkipPreference = (): void => {
    void window.onekit?.prefs?.logModelPref({ event: 'skipped' }).catch(() => undefined)
    setStep('login')
  }

  const runningId = Object.values(install.items).find((item) => item.state === 'running')?.id
  const current = STEP_ORDER.indexOf(step)

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6 py-10">
      <div className="w-full max-w-[560px]">
        <div className="mb-7 flex items-center gap-2.5">
          <ProductMark size={20} />
          <span className="text-[13px] font-semibold text-ink">{BRAND.product}</span>
          <span className="text-[12px] text-muted-2">{BRAND.tagline}</span>
          <TextButton variant="quiet" className="ml-auto" onClick={() => finish('/login')}>
            稍后设置
          </TextButton>
        </div>

        <div className="mb-2 flex items-center gap-1.5">
          {STEP_ORDER.map((item, index) => (
            <Dot key={item} index={index} current={current} />
          ))}
        </div>

        <h1 className="mt-4 text-[24px] leading-tight font-semibold tracking-tight text-ink">
          {STEP_TITLE[step]}
        </h1>
        <p className="mt-2 text-[13px] leading-[1.7] text-muted">{STEP_HINT[step]}</p>

        {step === 'scan' && (
          <Card className="mt-6 flex items-center gap-4 px-5 py-6">
            <Loader2 size={18} className="animate-spin text-muted-2" />
            <div className="min-w-0 flex-1 text-[13px] text-ink">
              {loading ? '正在读取本机已安装的应用…' : `检查完成：已安装 ${installedCount} 个应用`}
            </div>
          </Card>
        )}

        {step === 'pick' && (
          <>
            <Card className="mt-6 px-2 py-2">
              {APP_LIST.map((app) => {
                const state = apps?.[app.id]
                const info = installers[app.id]
                const installed = Boolean(state?.installed)
                const canDownload = Boolean(info?.hasDirectDownload)
                const selectable = !installed && canDownload
                return (
                  <AppRow
                    key={app.id}
                    id={app.id}
                    name={app.name}
                    picked={picked.includes(app.id)}
                    onToggle={selectable ? () => toggle(app.id) : undefined}
                    right={
                      installed ? (
                        <span className="text-[12px] text-teal">已装好</span>
                      ) : canDownload ? (
                        <span className="text-[12px] text-muted-2">{info?.sizeHint ?? '可自动安装'}</span>
                      ) : (
                        <span className="flex items-center gap-1.5">
                          <span className="text-[12px] text-muted-2">需手动安装</span>
                          <Button
                            variant="ghost"
                            size="xs"
                            iconRight={<ExternalLink size={12} />}
                            onClick={() => {
                              const url = info?.pageUrl
                              if (url) void window.onekit?.app?.openUrl(url)
                            }}
                          >
                            去官网
                          </Button>
                        </span>
                      )
                    }
                  />
                )
              })}
            </Card>

            <div className="mt-5 flex items-center gap-3">
              <Button
                className="flex-1"
                onClick={() => {
                  if (picked.length === 0) {
                    setStep(nextAfterInstall)
                    return
                  }
                  setStep('install')
                  void install.run(picked)
                }}
              >
                {installLabel}
                <ArrowRight size={15} />
              </Button>
            </div>
            <p className="mt-3 text-center text-[12px] leading-[1.7] text-muted-2">
              {manual.length === 0
                ? '装好之后可以随时在概览里补装其它应用'
                : `其余 ${manual.length} 个应用需到官网下载安装，装好回到这里会自动识别；也可以在概览里随时补装。`}
            </p>
          </>
        )}

        {step === 'install' && (
          <>
            <Card className="mt-6 px-2 py-2">
              {picked.map((id) => (
                <InstallRow key={id} id={id} state={install.items[id]?.state} message={install.items[id]?.message} runningId={runningId} />
              ))}
            </Card>

            <div className="mt-5 flex items-center gap-3">
              {install.running ? (
                <>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-muted-2">正在安装，请稍候…</span>
                  <Button variant="outline" size="sm" onClick={install.skipRest}>
                    跳过剩下的
                  </Button>
                </>
              ) : (
                <Button
                  className="flex-1"
                  onClick={() => setStep(nextAfterInstall)}
                >
                  继续
                  <ArrowRight size={15} />
                </Button>
              )}
            </div>
          </>
        )}

        {step === 'preference' && (
          <>
            <Card className="mt-6 px-2 py-2">
              {PREFERENCE_OPTIONS.map((option) => {
                const active = preference === option.id
                return (
                  <div
                    key={option.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setPreference(option.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        setPreference(option.id)
                      }
                    }}
                    className="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-hover"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-ink">{option.title}</div>
                      <p className="mt-1 text-[12px] leading-[1.7] text-muted">{option.desc}</p>
                    </div>
                    <span
                      className={cn(
                        'mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border transition-colors',
                        active ? 'border-ink bg-ink text-canvas' : 'border-line bg-card'
                      )}
                    >
                      {active && <Check size={12} strokeWidth={3} />}
                    </span>
                  </div>
                )
              })}
            </Card>

            <div className="mt-5 flex items-center gap-3">
              <Button
                className="flex-1"
                onClick={() => void handleSavePreference()}
                disabled={savingPreference}
              >
                {savingPreference ? '保存中…' : '继续'}
                <ArrowRight size={15} />
              </Button>
              <Button variant="outline" onClick={handleSkipPreference}>
                稍后设置
              </Button>
            </div>
            <p className="mt-3 text-center text-[12px] leading-[1.7] text-muted-2">
              会影响 Claude Code、ChatGPT 这类需要填模型的应用；不装这些应用就不需要选。
            </p>
          </>
        )}

        {step === 'login' && (
          <>
            <Card className="mt-6 px-5 py-5">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange/10 text-orange">
                  <LogIn size={15} />
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-ink">
                    {auth.loggedIn ? '已经登录' : '登录后即可使用'}
                  </div>
                  <p className="mt-1 text-[12px] leading-[1.7] text-muted">
                    {auth.loggedIn
                      ? '打开装好的应用时会先问你是否写入平台密钥，确认后直接可用。'
                      : '登录后打开应用时，会先问你是否写入平台密钥；确认一次之后直接可用，不需要自己填。'}
                  </p>
                </div>
              </div>

              {notice && <p className="mt-3 text-[12px] text-danger">{notice}</p>}
              {failedCount > 0 && (
                <p className="mt-3 text-[12px] text-muted">
                  有 {failedCount} 个应用没装成，可以在概览里重新装，不影响其它应用使用。
                </p>
              )}
            </Card>

            <div className="mt-5 flex items-center gap-3">
              {auth.loggedIn ? (
                <Button className="flex-1" onClick={() => finish('/overview')}>
                  开始使用
                  <ArrowRight size={15} />
                </Button>
              ) : (
                <>
                  <Button className="flex-1" onClick={handleLogin} disabled={loginPending}>
                    {loginPending ? '等待浏览器授权…' : `登录 ${BRAND.platformName}`}
                  </Button>
                  <Button variant="outline" onClick={() => finish('/login')}>
                    稍后
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** 安装中的一行：跑着的那项显示进度条，其余只显示状态 */
function InstallRow({
  id,
  state,
  message,
  runningId
}: {
  id: string
  state?: string
  message?: string
  runningId?: string
}) {
  const name = APP_LIST.find((app) => app.id === id)?.name ?? id
  const progress = useInstallProgress(id)
  const percent = progress && progress.phase !== 'done' ? progress.percent : state === 'done' ? 100 : 0

  const label =
    state === 'done'
      ? '已装好'
      : state === 'failed'
        ? (message ?? '安装失败')
        : state === 'skipped'
          ? '已跳过'
          : state === 'running'
            ? progress?.message ?? '正在下载…'
            : '等待中'

  return (
    <div className="px-3 py-3">
      <div className="flex items-center gap-3">
        <AppGlyph id={id as (typeof APP_LIST)[number]['id']} size={34} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{name}</span>
        <span
          className={cn(
            'shrink-0 text-[12px]',
            state === 'done' ? 'text-teal' : state === 'failed' ? 'text-danger' : 'text-muted-2'
          )}
        >
          {label}
        </span>
      </div>
      {state === 'running' && runningId === id && (
        <ProgressBar percent={percent} className="mt-2.5" />
      )}
    </div>
  )
}
