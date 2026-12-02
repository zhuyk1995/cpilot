/** 用户身份：只放能证明的来源，缺字段一律留空 */

export interface UserProfile {
  name?: string
  email?: string
  /**
   * 手机号。平台有一部分账号只有手机号（手机号注册，没有邮箱），
   * 早先归一化时把它塞进了 email，界面就按邮箱渲染出 `+8618317004274`。
   * 现在独立一个字段，展示层再决定怎么脱敏。
   */
  phone?: string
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
