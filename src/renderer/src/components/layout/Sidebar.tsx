import type { ComponentType } from 'react'
import { NavLink } from 'react-router-dom'
import { LayoutDashboard, Sparkles, MessageCircle, SquareTerminal, Settings } from 'lucide-react'
import { installTasks } from '../../data/mock'
import { cn } from '../../lib/format'
import { useLocalDetect } from '../../lib/useLocalDetect'
import { useProfile } from '../../lib/useProfile'

interface NavItem {
  to: string
  label: string
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
  tone?: 'orange'
  hasStatus?: boolean
}

const NAV: NavItem[] = [
  { to: '/overview', label: '概览', icon: LayoutDashboard },
  { to: '/apps/claude', label: 'Claude', icon: Sparkles, tone: 'orange', hasStatus: true },
  { to: '/apps/chatgpt', label: 'ChatGPT', icon: MessageCircle, hasStatus: true },
  { to: '/apps/claude-code', label: 'Claude Code', icon: SquareTerminal, hasStatus: true },
  { to: '/settings', label: '设置', icon: Settings }
]

export function Sidebar() {
  // 状态点一律走真实探测，与详情页保持同源（早先用 mock 的 ready 字段会与详情页打架）
  const { apps: localApps } = useLocalDetect()
  const { profile } = useProfile()
  const installingIds = new Set<string>(
    Object.entries(installTasks)
      .filter(([, task]) => task?.active)
      .map(([id]) => id)
  )

  return (
    <aside className="flex w-[240px] shrink-0 flex-col border-r border-line/70 px-6 pb-3 pt-3">
      <nav className="flex flex-col gap-1">
        {NAV.map((item) => {
          const Icon = item.icon
          const appId = item.to.replace('/apps/', '')
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex h-10 w-[180px] items-center gap-3 rounded-xl px-3 text-[13px] transition-colors',
                  isActive
                    ? 'bg-card font-semibold text-ink shadow-card'
                    : 'font-medium text-ink-2 hover:bg-white/60'
                )
              }
            >
              <Icon
                size={16}
                strokeWidth={1.7}
                className={item.tone === 'orange' ? 'text-orange' : 'text-current'}
              />
              <span className="truncate">{item.label}</span>
              {item.hasStatus &&
                (installingIds.has(appId) ? (
                  <span
                    className="ml-auto h-[7px] w-[7px] rounded-full border-[1.5px] border-orange"
                    title="正在安装"
                  />
                ) : localApps?.[appId]?.installed ? (
                  <span className="ml-auto h-[6px] w-[6px] rounded-full bg-teal" title="已就绪" />
                ) : (
                  <span className="ml-auto h-[6px] w-[6px] rounded-full bg-[#C9C2B6]" title="未安装" />
                ))}
            </NavLink>
          )
        })}
      </nav>

      <div className="mt-auto w-[180px] truncate px-3 pb-1 text-[12px] text-muted">{profile?.email ?? ''}</div>
    </aside>
  )
}