/** 用户身份：只放能证明的来源，缺字段一律留空 */

export interface UserProfile {
  name?: string
  email?: string
  /** 平台套餐；仅允许来自平台 API，不从 idToken 猜 */
  plan?: string
}

export interface ProfileResult {
  ok: boolean
  profile: UserProfile
  /** api = 平台接口；idToken = 本地解码 claims；空 = 无来源 */
  source?: 'api' | 'idToken'
  /** 供日志排查，界面不展示 */
  code?: string
}
