import { modelDisplayName } from '@shared/model-name'
import type { AppFilter, RequestRecord } from '../../types'
import { formatClock, formatCredits, formatInt } from '../../lib/format'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'

interface RequestTableProps {
  requests: RequestRecord[]
  filter: AppFilter
}

const FILTER_LABEL: Record<AppFilter, string> = {
  all: '全部应用',
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  'claude-code': 'Claude Code'
}

const HEAD_CELL = 'py-2.5 text-[11px] font-normal text-muted-2'

/** 最近请求明细：概览页底部通栏表格 */
export function RequestTable({ requests, filter }: RequestTableProps) {
  return (
    <Card className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <h3 className="text-[14px] font-semibold text-ink">最近请求</h3>
        <div className="flex items-center gap-3">
          <span className="text-[12px] text-muted">
            最新 {requests.length} 条（{FILTER_LABEL[filter]}）
          </span>
          <Button variant="ghost" size="sm" onClick={() => console.log('[renderer] view all requests')}>
            查看全部
          </Button>
        </div>
      </div>

      {/* 固定列宽：模型列吃掉剩余空间，数字列宽一致，上下才对得齐 */}
      <table className="w-full table-fixed border-collapse text-[12px]">
        <thead>
          <tr className="border-y border-line-soft">
            <th className={`${HEAD_CELL} w-[104px] pl-5 text-left`}>时间</th>
            <th className={`${HEAD_CELL} text-left`}>模型</th>
            <th className={`${HEAD_CELL} w-[84px] text-right`}>输入</th>
            <th className={`${HEAD_CELL} w-[84px] text-right`}>输出</th>
            <th className={`${HEAD_CELL} w-[84px] text-right`}>缓存</th>
            <th className={`${HEAD_CELL} w-[112px] pr-5 text-right`}>
              消耗 <span className="opacity-60">积分</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {requests.map((request) => (
            <tr key={request.id} className="border-b border-line-soft transition-colors last:border-0 hover:bg-cream">
              <td className="py-2.5 pl-5 text-muted tabular">{formatClock(request.time)}</td>
              <td className="truncate py-2.5 pr-4 text-ink-2" title={request.model}>
                {modelDisplayName(request.model)}
              </td>
              <td className="py-2.5 text-right text-muted tabular">{formatInt(request.input)}</td>
              <td className="py-2.5 text-right text-muted tabular">{formatInt(request.output)}</td>
              <td className="py-2.5 text-right text-muted tabular">
                {request.cache ? formatInt(request.cache) : '—'}
              </td>
              <td className="py-2.5 pr-5 text-right text-ink-2 tabular">
                {formatCredits(request.cost)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}
