import { useEffect, useState } from 'react'
import { Check, ChevronDown, ListChecks } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { buildChecklist, type ChecklistApp, type ChecklistStepState } from '@shared/checklist'
import { cn } from '../../lib/format'
import { useAuthStatus } from '../../lib/useAuthStatus'
import { Button, TextButton } from '../ui/Button'

/** 完成后再停留一会儿，然后整条淡出；不给用户「刚出现就消失」的突兀感 */
const LEAVE_AFTER_DONE_MS = 1100
const LEAVE_ANIMATION_MS = 320
/** 配置进行中：每 2.5 秒重探一次，最多 8 次（约 20 秒），避免无限转圈 */
const POLL_INTERVAL_MS = 2500
const POLL_MAX_TRIES = 8

function StepMark({ index, state }: { index: number; state: ChecklistStepState }) {
  if (state === 'done') {
    return (
      <span className="mt-[1px] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-teal/15 text-teal">
        <Check size={11} strokeWidth={3.2} />
      </span>
    )
  }
  return (
    <span
      className={cn(
        'mt-[1px] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border text-[11px] font-medium tabular',
        state === 'active' ? 'border-orange text-orange' : 'border-line text-muted-2'
      )}
    >
      {index + 1}
    </span>
  )
}

/**
 * 概览顶部的首次设置清单。
 *
 * 三步全自动：检测（面板挂载即开始）、登录（唯一要点的按钮）、配置（主进程登录后自动做）。
 * 三步完成后自动折叠、停留一秒多、整条淡出，并把「已完成」写进 prefs，之后再也不出现。
 */
export function SetupChecklist({
  apps,
  detected,
  redetect
}: {
  apps: ChecklistApp[]
  detected: boolean
  redetect: (force?: boolean) => void
}) {
  const navigate = useNavigate()
  const auth = useAuthStatus()
  const [visibility, setVisibility] = useState<'unknown' | 'show' | 'hidden'>('unknown')
  const [collapsed, setCollapsed] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [pending, setPending] = useState(false)
  const [settled, setSettled] = useState(false)

  const view = buildChecklist({
    detected,
    authChecked: auth.checked,
    loggedIn: auth.loggedIn,
    apps,
    settled
  })

  // 走完过一次就不再显示。等主进程答复前什么都不渲染，避免「闪一下又消失」。
  useEffect(() => {
    const api = window.cpilot?.onboarding
    if (!api) {
      setVisibility('show')
      return
    }
    let alive = true
    void api
      .get()
      .then(({ done }) => {
        if (alive) setVisibility(done ? 'hidden' : 'show')
      })
      .catch(() => {
        if (alive) setVisibility('show')
      })
    return () => {
      alive = false
    }
  }, [])

  // 用户可能在清单里点登录：授权结束（成功或取消）都要把按钮恢复
  useEffect(() => {
    const api = window.cpilot?.auth
    if (!api?.onResult) return
    return api.onResult(() => setPending(false))
  }, [])

  const configuring = view.steps[2].state === 'active'

  // 配置进行中：靠重探拿到每个应用的最新状态，把「进度」变成真的
  useEffect(() => {
    if (!configuring || settled) return
    let tries = 0
    const timer = window.setInterval(() => {
      tries += 1
      redetect(true)
      if (tries >= POLL_MAX_TRIES) {
        window.clearInterval(timer)
        setSettled(true)
      }
    }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [configuring, settled, redetect])

  // 完成：先收列表，再整条淡出，最后写入「已完成」
  useEffect(() => {
    if (!view.allDone || visibility !== 'show') return
    setCollapsed(true)
    const fade = window.setTimeout(() => setLeaving(true), LEAVE_AFTER_DONE_MS)
    const hide = window.setTimeout(() => {
      setVisibility('hidden')
      void window.cpilot?.onboarding?.complete().catch(() => undefined)
    }, LEAVE_AFTER_DONE_MS + LEAVE_ANIMATION_MS)
    return () => {
      window.clearTimeout(fade)
      window.clearTimeout(hide)
    }
  }, [view.allDone, visibility])

  if (visibility !== 'show') return null

  const handleLogin = (): void => {
    const api = window.cpilot?.auth
    if (!api) {
      navigate('/login')
      return
    }
    setPending(true)
    void api
      .start()
      .then((result) => {
        if (!result.ok) setPending(false)
      })
      .catch(() => setPending(false))
  }

  return (
    <div
      className={cn(
        'mt-4 grid transition-all duration-300 ease-out',
        leaving ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'
      )}
    >
      <div className="overflow-hidden">
        <section className="rounded-card border border-line bg-card">
          {/*
            这里是整条卡片的折叠头：命中区是整个宽度、hover 是整行浅底，
            不属于「文字动作」也不是胶囊按钮，所以不进 Button 家族；
            但焦点环必须和全站一致，键盘用户才找得到当前位置。
          */}
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-expanded={!collapsed}
            className="flex w-full items-center gap-2.5 rounded-t-card px-5 py-3.5 text-left transition-colors hover:bg-ink/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange/40"
          >
            <span
              className={cn(
                'grid h-5 w-5 shrink-0 place-items-center rounded-full',
                view.allDone ? 'bg-teal/15 text-teal' : 'bg-orange/10 text-orange'
              )}
            >
              {view.allDone ? (
                <Check size={12} strokeWidth={3.2} />
              ) : (
                <ListChecks size={12} strokeWidth={2.2} />
              )}
            </span>

            <span className="text-[13px] font-medium text-ink">首次设置</span>
            <span className="text-[11px] text-muted-2 tabular">
              {view.doneCount}/{view.total}
            </span>
            {view.allDone && <span className="text-[12px] text-teal">已完成</span>}

            <ChevronDown
              size={14}
              className={cn(
                'ml-auto shrink-0 text-muted-2 transition-transform',
                (collapsed || view.allDone) && '-rotate-90'
              )}
            />
          </button>

          {/* 折叠用 grid-rows 过渡：比直接卸载平滑，也顺带把「完成」这一下做得自然 */}
          <div
            className={cn(
              'grid transition-all duration-300 ease-out',
              collapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'
            )}
          >
            <ol className="divide-y divide-line-soft overflow-hidden border-t border-line-soft">
              {view.steps.map((step, index) => (
                <li key={step.id} className="flex items-start gap-3 px-5 py-3.5">
                  <StepMark index={index} state={step.state} />
                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        'text-[13px] leading-5',
                        step.state === 'pending' ? 'text-muted-2' : 'font-medium text-ink'
                      )}
                    >
                      {step.title}
                    </div>
                    <p className="mt-0.5 text-[12px] leading-[1.6] text-muted">{step.detail}</p>
                  </div>

                  {step.id === 'login' && step.state === 'active' && (
                    <Button size="sm" onClick={handleLogin} disabled={pending} className="mt-0.5">
                      {pending ? '等待授权…' : '登录'}
                    </Button>
                  )}

                  {step.id === 'configure' &&
                    step.state === 'active' &&
                    settled &&
                    view.firstPendingAppId && (
                      <TextButton
                        variant="accent"
                        className="mt-0.5 shrink-0"
                        onClick={() => navigate(`/apps/${view.firstPendingAppId}`)}
                      >
                        去处理
                      </TextButton>
                    )}
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>
    </div>
  )
}
