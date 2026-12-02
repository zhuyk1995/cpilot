import { useEffect, useState } from 'react'
import type { UserProfile } from '@shared/profile'
import { account } from '../data/mock'

/** 一次渲染会话只取一次，避免侧栏/概览/设置各打一次 /me */
let cached: Promise<UserProfile> | null = null

function load(): Promise<UserProfile> {
  if (!cached) {
    const request = window.cpilot?.auth.profile()
    cached = request ? request.then((result) => result.profile).catch(() => ({})) : Promise.resolve({})
  }
  return cached
}

/** 登录态变化后调用，丢弃缓存 */
export function refreshProfileCache(): void {
  cached = null
}

/**
 * 用户身份：真实环境只认 /me 或 idToken；浏览器预览态用 mock 调样式。
 * 任何来源都拿不到时返回空 profile，由调用方隐藏字段，不回退假数据。
 */
export function useProfile(): { profile: UserProfile | null; preview: boolean } {
  const [preview] = useState(() => !window.cpilot?.auth)
  const [profile, setProfile] = useState<UserProfile | null>(null)

  useEffect(() => {
    if (preview) return
    let cancelled = false
    void load().then((value) => {
      if (!cancelled) setProfile(value)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return { profile: preview ? account : profile, preview }
}
