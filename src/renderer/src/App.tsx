import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AppDetailPage } from './pages/AppDetailPage'
import { LoginPage } from './pages/LoginPage'
import { OverviewPage } from './pages/OverviewPage'
import { RequestsPage } from './pages/RequestsPage'
import { SettingsPage } from './pages/SettingsPage'
import { WelcomePage } from './pages/WelcomePage'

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

/**
 * 入口分流：没走过首次向导就直接进向导，走过才去登录页。
 *
 * 判断放在这里而不是各页面里，是为了让「新装机器先装好、再登录」这条主线只有一处控制——
 * 之前入口写死跳登录页，装之前用户看到的是一张空概览。
 */
function Start() {
  const [target, setTarget] = useState<string | null>(null)

  useEffect(() => {
    const api = window.cpilot?.onboarding
    if (!api) {
      setTarget('/login')
      return
    }
    let alive = true
    void api
      .get()
      .then(({ done }) => {
        if (alive) setTarget(done ? '/login' : '/welcome')
      })
      .catch(() => {
        if (alive) setTarget('/login')
      })
    return () => {
      alive = false
    }
  }, [])

  return target ? <Navigate to={target} replace /> : null
}

export default function App() {
  return (
    <HashRouter>
      <DeepLink />
      <Routes>
        <Route path="/" element={<Start />} />
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/requests" element={<RequestsPage />} />
        <Route path="/apps/:id" element={<AppDetailPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </HashRouter>
  )
}
