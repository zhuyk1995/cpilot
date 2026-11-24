import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { PageShell } from '../components/layout/PageShell'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { apps } from '../data/mock'

export function AppDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const app = apps.find((item) => item.id === id)

  if (!app) return <Navigate to="/overview" replace />

  return (
    <PageShell>
      <div className="flex items-center gap-3">
        <h1 className="text-[30px] font-bold tracking-[-0.01em] text-ink">{app.name}</h1>
        <span className="flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-[11.5px] text-muted">
          <span className="h-[5px] w-[5px] rounded-full bg-teal" />
          已就绪 · {app.version}
        </span>
      </div>

      <Card className="mt-6 max-w-[760px] px-6 py-12 text-center">
        <p className="text-[14px] font-semibold text-ink">安装与配置将在下一期提供</p>
        <p className="mx-auto mt-2 max-w-[420px] text-[12.5px] leading-relaxed text-muted">
          当前版本仅还原界面，该应用的安装、配置与专用密钥创建尚未接入。
        </p>
        <Button variant="outline" size="sm" className="mt-6" onClick={() => navigate('/overview')}>
          返回概览
        </Button>
      </Card>
    </PageShell>
  )
}