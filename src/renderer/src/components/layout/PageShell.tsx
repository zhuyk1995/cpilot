import type { ReactNode } from 'react'
import { WhatsNewGate } from '../settings/WhatsNewGate'
import { Sidebar } from './Sidebar'
import { TitleBar } from './TitleBar'

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-y-auto px-6 pb-10 pt-6">{children}</main>
      </div>
      {/* 更新后首次进入主界面时弹一次，登录页不打扰 */}
      <WhatsNewGate />
    </div>
  )
}
