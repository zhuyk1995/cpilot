import type { ReactElement } from 'react'
import { LayoutDashboard, Settings } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import type { AppId } from '../../types'
import { cn, formatPhoneAccount, isPhoneAccount, maskPhoneAccount } from '../../lib/format'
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

const APP_ITEMS: NavItem[] = [
  { to: '/apps/claude', label: 'Claude', glyph: 'claude', hasStatus: true },
  { to: '/apps/chatgpt', label: 'ChatGPT', glyph: 'chatgpt', hasStatus: true },
  { to: '/apps/claude-code', label: 'Claude Code', glyph: 'claude-code', hasStatus: true },
  { to: '/apps/deepseek', label: 'DeepSeek', glyph: 'deepseek', hasStatus: true },
  { to: '/apps/loop', label: 'Loop', glyph: 'loop', hasStatus: true },
  { to: '/apps/aigc-studio', label: 'AIGC Studio', glyph: 'aigc-studio', hasStatus: true },
  { to: '/apps/callfans-lite', label: 'CallFans Lite', glyph: 'callfans-lite', hasStatus: true }
]

const ITEM_BASE =
  'flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] transition-colors'

/**
 * 状态点只表达「需要你知道的事」：
 * 可更新 / 正在安装 / 未安装 / 已停用。已就绪不再画绿点——五个绿点只是噪音，
 * 而且卡片和详情页都写了同一件事。
 */
function StatusMark({
  installed,
  updateAvailable,
  installing,
  disabled
}: {
  installed?: boolean
  updateAvailable?: boolean
  installing: boolean
  disabled: boolean
}) {
  if (disabled) {
    return (
      <span className="shrink-0 rounded-[4px] border border-line px-1 text-[11px] leading-[15px] font-normal text-muted-2">
        已停用
      </span>
    )
  }
  if (installing) {
    return (
      <span
        className="h-[7px] w-[7px] shrink-0 rounded-full border-[1.5px] border-orange"
        title="正在安装"
      />
    )
  }
  if (updateAvailable) {
    return <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-orange" title="可更新" />
  }
  if (!installed) {
    return (
      <span
        className="h-[6px] w-[6px] shrink-0 rounded-full border-[1.5px] border-muted-2/40"
        title="未安装"
      />
    )
  }
  return null
}

export function Sidebar() {
  // 状态点一律走真实探测，与详情页保持同源
  const { apps: localApps } = useLocalDetect()
  const { profile } = useProfile()
  // 有邮箱用邮箱；只有手机号的账户显示脱敏号码，不把 +86 长串直接摊在界面上
  const account = profile?.email || profile?.phone
  const accountIsPhone = isPhoneAccount(account)
  const installingIds = new Set(useInstallingIds())
  const { disabled } = usePrefs()

  const renderItem = (item: NavItem): ReactElement => {
    const Icon = item.icon
    const appId = item.to.replace('/apps/', '')
    const state = localApps?.[appId]
    const isDisabled = disabled.includes(appId)

    return (
      <NavLink
        key={item.to}
        to={item.to}
        title={item.label}
        className={({ isActive }) =>
          cn(
            ITEM_BASE,
            isActive
              ? 'bg-card font-semibold text-ink shadow-card'
              : 'font-medium text-ink-2 hover:bg-ink/5 hover:text-ink'
          )
        }
      >
        {item.glyph ? (
          <AppGlyph id={item.glyph} size={20} icon={localApps?.[item.glyph]?.icon} />
        ) : Icon ? (
          <Icon size={17} strokeWidth={1.9} className="shrink-0" />
        ) : null}

        <span
          className={cn('min-w-0 flex-1 truncate leading-[1.35]', isDisabled && 'text-muted-2')}
        >
          {item.label}
        </span>

        {item.hasStatus && (
          <StatusMark
            installed={state?.installed}
            updateAvailable={state?.updateAvailable}
            installing={installingIds.has(appId)}
            disabled={isDisabled}
          />
        )}
      </NavLink>
    )
  }

  return (
    <aside className="flex w-[200px] shrink-0 flex-col border-r border-line/70 px-3 pb-3 pt-2">
      <nav className="flex flex-col gap-0.5">
        <NavLink
          to="/overview"
          className={({ isActive }) =>
            cn(
              ITEM_BASE,
              isActive
                ? 'bg-card font-semibold text-ink shadow-card'
                : 'font-medium text-ink-2 hover:bg-ink/5 hover:text-ink'
            )
          }
        >
          <LayoutDashboard size={17} strokeWidth={1.9} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">概览</span>
        </NavLink>

        <div className="mt-2 mb-1 px-2.5 text-[11px] font-medium tracking-[0.08em] text-muted-2">
          应用
        </div>
        {APP_ITEMS.map(renderItem)}
      </nav>

      {/* 设置与账号固定在底部：和上面的应用列表不是同一层信息 */}
      <div className="mt-auto pt-2">
        <div className="mb-1 h-px bg-line/70" aria-hidden="true" />
        <NavLink
          to="/settings"
          className={({ isActive }) =>
            cn(
              ITEM_BASE,
              isActive
                ? 'bg-card font-semibold text-ink shadow-card'
                : 'font-medium text-ink-2 hover:bg-ink/5 hover:text-ink'
            )
          }
        >
          <Settings size={17} strokeWidth={1.9} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">设置</span>
        </NavLink>
        {account && (
          <div
            className="mt-1.5 truncate px-2.5 text-[11px] leading-4 text-muted-2"
            title={accountIsPhone ? formatPhoneAccount(account) : account}
          >
            {accountIsPhone ? maskPhoneAccount(account) : account}
          </div>
        )}
      </div>
    </aside>
  )
}
