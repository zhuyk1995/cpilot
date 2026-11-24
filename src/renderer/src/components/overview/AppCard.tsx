import { ArrowUpRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { AppInfo } from '../../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'

function ClaudeGlyph() {
  return (
    <span className="grid h-[54px] w-[54px] shrink-0 place-items-center rounded-[14px] border border-line bg-card">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {Array.from({ length: 8 }).map((_, index) => (
          <line
            key={index}
            x1="12"
            y1="12"
            x2="12"
            y2="3.4"
            stroke="#C25A31"
            strokeWidth="1.6"
            strokeLinecap="round"
            transform={`rotate(${index * 45} 12 12)`}
          />
        ))}
      </svg>
    </span>
  )
}

function ChatGptGlyph() {
  return (
    <span className="grid h-[54px] w-[54px] shrink-0 place-items-center rounded-[14px] bg-[#17140F]">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2.8l2.5 4.3-2.5 4.3-2.5-4.3L12 2.8zM2.8 12l4.3-2.5 4.3 2.5-4.3 2.5L2.8 12zm9.2 9.2l-2.5-4.3 2.5-4.3 2.5 4.3-2.5 4.3zM21.2 12l-4.3 2.5-4.3-2.5 4.3-2.5 4.3 2.5z"
          stroke="#fff"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

function ClaudeCodeGlyph() {
  return (
    <span className="grid h-[54px] w-[54px] shrink-0 place-items-center rounded-[14px] bg-[#17140F]">
      <span className="font-mono text-[13px] font-bold tracking-tight text-orange">&gt;_</span>
    </span>
  )
}

function AppGlyph({ id }: { id: AppInfo['id'] }) {
  if (id === 'chatgpt') return <ChatGptGlyph />
  if (id === 'claude-code') return <ClaudeCodeGlyph />
  return <ClaudeGlyph />
}

export function AppCard({ app }: { app: AppInfo }) {
  const navigate = useNavigate()

  return (
    <Card className="flex items-center gap-4 px-5 py-[18px] transition-shadow hover:shadow-card-hover">
      <AppGlyph id={app.id} />

      <div className="min-w-0 flex-1">
        <div className="text-[17px] font-semibold tracking-tight text-ink">{app.name}</div>
        <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
          <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-teal" />
          <span className="truncate">已就绪 · {app.version}</span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => navigate(`/apps/${app.id}`)}>
          管理
        </Button>
        <Button
          size="sm"
          iconRight={<ArrowUpRight size={14} strokeWidth={2} />}
          onClick={() => console.log('[renderer] open app', app.id)}
        >
          打开
        </Button>
      </div>
    </Card>
  )
}