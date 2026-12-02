import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AppDetailPage } from './pages/AppDetailPage'
import { LoginPage } from './pages/LoginPage'
import { OverviewPage } from './pages/OverviewPage'
import { SettingsPage } from './pages/SettingsPage'

/**
 * 主进程可以要求界面跳转（目前是「点了余额提醒 → 打开概览」）。
 * HashRouter 下要走 useNavigate，直接改 location.hash 不会同步路由状态。
 */
function DeepLink() {
  const navigate = useNavigate()

  useEffect(() => {
    const api = window.cpilot?.app
    if (!api?.onNavigate) return
    return api.onNavigate((path) => navigate(path))
  }, [navigate])

  return null
}

export default function App() {
  return (
    <HashRouter>
      <DeepLink />
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/apps/:id" element={<AppDetailPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </HashRouter>
  )
}
