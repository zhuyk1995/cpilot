import { LayoutDashboard, Settings } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import type { AppId } from '../../types'
import { cn } from '../../lib/format'
import { useInstallingIds } from '../../lib/installStore'
import { useLocalDetect } from '../../lib/useLocalDetect'
import { usePrefs } from '../../lib/usePrefs'
import { useProfile } from '../../lib/useProfile'
import { AppGlyph } from '../ui/AppGlyph'

interface NavItem {
  to: string
  label: string
  /** 应用项用卡片同款品牌图标；导航项用线性图标 */
  glyph?: AppId
  icon?: typeof LayoutDashboard
  hasStatus?: boolean
}

const NAV: NavItem[] = [
  { to: '/overview', label: '概览', icon: LayoutDashboard },
  { to: '/apps/claude', label: 'Claude', glyph: 'claude', hasStatus: true },
  { to: '/apps/chatgpt', label: 'ChatGPT', glyph: 'chatgpt', hasStatus: true },
  { to: '/apps/claude-code', label: 'Claude Code', glyph: 'claude-code', hasStatus: true },
  { to: '/apps/deepseek', label: 'DeepSeek', glyph: 'deepseek', hasStatus: true },
  { to: '/apps/loop', label: 'Loop', glyph: 'loop', hasStatus: true },
  { to: '/settings', label: '设置', icon: Settings }
]

export function Sidebar() {
  // 状态点一律走真实探测，与详情页保持同源
  const { apps: localApps } = useLocalDetect()
  const { profile } = useProfile()
  const installingIds = new Set(useInstallingIds())
  const { disabled } = usePrefs()

  return (
    <aside className="flex w-[200px] shrink-0 flex-col border-r border-line/70 px-4 pb-3 pt-3">
      <nav className="flex flex-col gap-0.5">
        {NAV.map((item) => {
          const Icon = item.icon
          const appId = item.to.replace('/apps/', '')
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex min-h-9 w-[168px] items-center gap-2.5 rounded-xl px-2.5 py-1 text-[13px] font-semibold transition-colors',
                  isActive ? 'bg-card text-ink shadow-card' : 'text-ink hover:bg-white/60'
                )
              }
            >
              {item.glyph ? (
                <AppGlyph id={item.glyph} size={20} />
              ) : Icon ? (
                <Icon size={17} strokeWidth={1.9} className="shrink-0" />
              ) : null}
              <span
                className={cn(
                  'min-w-0 flex-1 truncate leading-[1.35]',
                  item.hasStatus && disabled.includes(appId) && 'text-muted-2'
                )}
              >
                {item.label}
              </span>
              {item.hasStatus &&
                (disabled.includes(appId) ? (
                  <span className="shrink-0 rounded-[4px] border border-line px-1 py-[1px] text-[10px] font-normal text-muted-2">
                    已停用
                  </span>
                ) : installingIds.has(appId) ? (
                  <span
                    className="h-[7px] w-[7px] shrink-0 rounded-full border-[1.5px] border-orange"
                    title="正在安装"
                  />
                ) : localApps?.[appId]?.updateAvailable ? (
                  <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-orange" title="可更新" />
                ) : localApps?.[appId]?.installed ? (
                  <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-teal" title="已就绪" />
                ) : (
                  <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-[#C9C2B6]" title="未安装" />
                ))}
            </NavLink>
          )
        })}
      </nav>

      <div className="mt-auto w-[168px] truncate px-2.5 pb-1 text-[11px] text-muted">{profile?.email ?? ''}</div>
    </aside>
  )
}
