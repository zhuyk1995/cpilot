import type { ReactNode } from 'react'

export interface DefinitionItem {
  label: ReactNode
  value: ReactNode
  /** 值用等宽字体（路径、密钥名这类） */
  mono?: boolean
}

interface DefinitionListProps {
  items: DefinitionItem[]
  className?: string
}

/** 左标签 / 右值 的键值列表，用于接入配置、设备信息等 */
export function DefinitionList({ items, className = '' }: DefinitionListProps) {
  return (
    <dl className={`divide-y divide-line-soft ${className}`}>
      {items.map((item, index) => (
        <div key={index} className="flex items-start justify-between gap-6 py-2.5 first:pt-0 last:pb-0">
          <dt className="shrink-0 text-[13px] leading-6 text-muted">{item.label}</dt>
          <dd
            className={`min-w-0 text-right text-[13px] leading-6 text-ink-2 ${item.mono ? 'font-mono break-all' : ''}`}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}
