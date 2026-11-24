import { useNavigate } from 'react-router-dom'
import { PageShell } from '../components/layout/PageShell'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { BRAND } from '../brand'
import { account } from '../data/mock'

export function SettingsPage() {
  const navigate = useNavigate()

  const handleLogout = () => {
    console.log('[renderer] logout')
    navigate('/login', {
      state: { toast: '已退出登录，各应用中的接入配置已移除，专用密钥已删除。' }
    })
  }

  return (
    <PageShell>
      <h1 className="text-[30px] font-bold tracking-[-0.01em] text-ink">设置</h1>

      <Card className="mt-6 max-w-[760px] divide-y divide-line-soft px-6">
        <div className="flex items-center justify-between gap-6 py-4">
          <span className="text-[13.5px] text-muted">账号</span>
          <span className="truncate text-[13.5px] font-medium text-ink">{account.email}</span>
        </div>
        <div className="flex items-center justify-between gap-6 py-4">
          <span className="text-[13.5px] text-muted">版本</span>
          <span className="text-[13.5px] font-medium text-ink tabular">{BRAND.version}</span>
        </div>
        <div className="flex items-center justify-between gap-6 py-4">
          <span className="text-[13.5px] text-muted">登录状态</span>
          <Button variant="outline" size="sm" onClick={handleLogout}>
            退出登录
          </Button>
        </div>
      </Card>
    </PageShell>
  )
}