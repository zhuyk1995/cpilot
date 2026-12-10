/**
 * 全应用唯一的错误文案表。
 *
 * 规则：
 *   1. 一个错误码只对应一句人话，外加「能不能直接重试」；
 *   2. 界面只渲染这里出来的文案，绝不拼接 HTTP 状态、哈希、校验结果之类的技术词；
 *   3. 原始 code（`http_401`、`verify_failed`、`API_KEY_REQUIRED`…）只用于日志与分支，
 *      跨进程返回前统一收敛成这里的 key。
 *
 * 新增错误码 = 只改这一个文件（外加产生该错误的调用点选一个 key）。
 */

export type ErrorCopy = {
  /** 一句人话：说清「发生了什么 + 该怎么办」 */
  text: string
  /** 用户原地再点一次有没有意义；需要先改配置/充值/登录的为 false */
  retryable: boolean
}

/**
 * 全量错误码。key 直接跨进程传输，改名等于破坏兼容。
 */
export const ERROR_TABLE = {
  // ── 登录 / 密钥 ───────────────────────────────────────────────
  auth_required: { text: '需要登录后才能继续', retryable: false },
  auth_failed: {
    text: '身份没有验证通过：请重新登录；如果密钥是自己填的，请确认密钥和地址来自同一平台',
    retryable: false
  },
  session_expired: { text: '登录状态已过期，请重新登录', retryable: false },
  already_pending: { text: '登录正在进行中，请先在浏览器里完成授权', retryable: false },
  login_cancelled: { text: '已取消登录', retryable: true },
  no_key: { text: '还没有可用的密钥，请先登录或手动填入', retryable: false },
  key_unavailable: { text: '平台暂时没有返回密钥，请稍后再试', retryable: true },
  token_exchange_failed: { text: '登录凭证换取失败，请重新登录', retryable: true },
  state_mismatch: { text: '登录校验没有通过，请重新登录', retryable: true },
  port_unavailable: {
    text: '本机登录回调端口被占用，请关闭占用该端口的程序后重试',
    retryable: true
  },
  login_timeout: {
    text: '等待浏览器授权超时，请重新登录；如果浏览器提示回调地址不合法，请联系管理员加入白名单',
    retryable: true
  },

  // ── 网络 / 服务 ──────────────────────────────────────────────
  network: { text: '网络连不上，请检查网络或代理后重试', retryable: true },
  timeout: { text: '等待超时，请稍后重试', retryable: true },
  invalid_url: { text: '网关地址没填或格式不对，请检查后重试', retryable: true },
  rate_limited: { text: '操作太频繁，请稍后再试', retryable: true },
  payment_required: { text: '账号余额不足，请充值后重试', retryable: false },
  server_error: { text: '服务暂时不可用，请稍后重试', retryable: true },
  not_found: { text: '没找到对应的服务，请确认地址后重试', retryable: false },
  invalid_response: { text: '收到的内容不完整或不合法，请稍后再试', retryable: true },
  config_error: { text: '服务配置不完整，请联系管理员处理', retryable: false },
  permission_denied: { text: '没有权限完成这个操作，请检查权限后重试', retryable: false },
  unknown: { text: '操作没有成功，请稍后重试', retryable: true },

  // ── 本机应用 ─────────────────────────────────────────────────
  app_not_found: { text: '没在本机找到这个应用，请先安装后重试', retryable: false },
  app_not_installed: { text: '本机还没有安装这个应用', retryable: false },
  launch_failed: { text: '启动应用失败，请手动打开，或重新检测后再试', retryable: true },
  not_configurable: { text: '这个应用不支持自动接入，请在应用内按手动步骤完成设置', retryable: false },
  config_parse_failed: { text: '应用现有配置读不懂，已保持原样；请检查配置或改为手动设置', retryable: false },
  verify_failed: { text: '写入后检查没通过，已恢复原配置，请重试或改为手动设置', retryable: true },
  write_failed: { text: '写入应用配置失败，请检查文件权限后重试', retryable: true },
  missing_settings: { text: '还没有可用的服务地址，请先在「设置」里完成配置', retryable: false },
  backup_missing: { text: '找不到那次接入留下的备份，无法恢复', retryable: false },
  backup_corrupt: { text: '备份文件已损坏，无法恢复', retryable: false },

  // ── 安装 / 卸载 ──────────────────────────────────────────────
  installer_missing: { text: '没找到这个应用的安装包，请稍后再试或手动安装', retryable: false },
  disk_full: {
    text: '磁盘空间不够完成安装：请清理一些文件后重试，或换一个剩余空间更大的磁盘',
    retryable: true
  },
  installer_untrusted: { text: '安装包来源不是官方渠道，已停止下载', retryable: false },
  installer_not_ready: { text: '安装包正在准备中，请稍后再试', retryable: true },
  installer_incomplete: { text: '安装包下载不完整，请重新下载', retryable: true },
  installer_verify_failed: { text: '安装包下载后检查没通过，请重新下载', retryable: true },
  installer_download_failed: { text: '安装包下载失败，请检查网络或代理后重试', retryable: true },
  install_failed: { text: '安装没有完成，请稍后重试或手动安装', retryable: true },
  uninstall_failed: { text: '卸载没有完成，请稍后重试', retryable: true },
  uninstall_blocked: { text: '有应用配置没能还原，已中止卸载；请先备份配置后再试', retryable: false },
  manual_uninstall: { text: '这个应用要在浏览器里移除，本页不代为卸载', retryable: false },
  launcher_missing: { text: '没找到卸载程序，请手动删除安装目录完成卸载', retryable: false },

  // ── 更新 ────────────────────────────────────────────────────
  update_check_failed: { text: '检查更新失败，请稍后再试', retryable: true },
  update_unavailable: { text: '更新服务暂时连不上，请检查网络后重试', retryable: true },
  update_denied: { text: '更新服务拒绝了访问，请联系管理员检查发布配置', retryable: false },
  update_manifest_missing: { text: '还没有发布更新清单，请稍后再试', retryable: true },
  update_format_invalid: { text: '更新信息不完整或不合法，请稍后再试', retryable: true },
  update_asset_missing: {
    text: '这个新版本没有适合本机的安装包，请稍后再试或联系管理员',
    retryable: false
  },
  update_download_failed: { text: '下载安装包失败，请检查网络后重试', retryable: true },
  update_download_stalled: { text: '下载长时间没有进展，请重试', retryable: true },
  update_download_timeout: { text: '下载超时，请重试', retryable: true },

  // ── 其他 ────────────────────────────────────────────────────
  unsupported_url: { text: '只支持打开网页链接', retryable: false },
  open_failed: { text: '打开失败，请手动打开', retryable: true },
  vault_write_failed: { text: '保存密钥失败，请重试', retryable: true },
  billing_account_provisioning: { text: '权益账户正在开通，请稍后重试', retryable: true }
} satisfies Record<string, ErrorCopy>

export type ErrorCode = keyof typeof ERROR_TABLE

/**
 * 历史 / 上游错误码 → 统一错误码。
 * 平台、网关、Electron、Node 各说各话，收敛在这一张表里。
 */
const ALIASES: Record<string, ErrorCode> = {
  // 登录 / 鉴权
  '401': 'auth_failed',
  http_401: 'auth_failed',
  unauthorized: 'auth_failed',
  unauthenticated: 'auth_required',
  api_key_required: 'auth_failed',
  invalid_token: 'auth_failed',
  invalid_grant: 'auth_failed',
  session_expired: 'session_expired',
  token_expired: 'session_expired',
  refresh_failed: 'session_expired',
  already_pending: 'already_pending',
  cancelled: 'login_cancelled',
  login_cancelled: 'login_cancelled',
  state_mismatch: 'state_mismatch',
  missing_code: 'state_mismatch',
  token_exchange_failed: 'token_exchange_failed',
  port_unavailable: 'port_unavailable',
  login_timeout: 'login_timeout',
  no_key: 'no_key',
  key_unavailable: 'key_unavailable',

  // 网络 / 服务
  '403': 'permission_denied',
  http_403: 'permission_denied',
  forbidden: 'permission_denied',
  '402': 'payment_required',
  http_402: 'payment_required',
  insufficient_balance: 'payment_required',
  quota_exceeded: 'payment_required',
  '429': 'rate_limited',
  http_429: 'rate_limited',
  too_many_requests: 'rate_limited',
  '404': 'not_found',
  http_404: 'not_found',
  network: 'network',
  network_unreachable: 'network',
  fetch_failed: 'network',
  econnrefused: 'network',
  enotfound: 'network',
  econnreset: 'network',
  timeout: 'timeout',
  aborterror: 'timeout',
  timeouterror: 'timeout',
  server_error: 'server_error',
  internal_error: 'server_error',
  invalid_url: 'invalid_url',
  config: 'config_error',
  config_error: 'config_error',

  // 本机应用
  no_target: 'app_not_found',
  unknown_target: 'app_not_found',
  app_not_found: 'app_not_found',
  not_installed: 'app_not_installed',
  app_not_installed: 'app_not_installed',
  not_configurable: 'not_configurable',
  parse_failed: 'config_parse_failed',
  config_parse_failed: 'config_parse_failed',
  verify_failed: 'verify_failed',
  io_failed: 'write_failed',
  write_failed: 'write_failed',
  eacces: 'permission_denied',
  eperm: 'permission_denied',
  missing_settings: 'missing_settings',
  no_backup: 'backup_missing',
  backup_missing: 'backup_missing',
  corrupt_backup: 'backup_corrupt',
  backup_corrupt: 'backup_corrupt',
  launch_failed: 'launch_failed',

  // 安装 / 卸载
  installer_missing: 'installer_missing',
  disk_full: 'disk_full',
  installer_untrusted: 'installer_untrusted',
  installer_not_ready: 'installer_not_ready',
  installer_incomplete: 'installer_incomplete',
  installer_download_failed: 'installer_download_failed',
  installer_verify_failed: 'installer_verify_failed',
  install_failed: 'install_failed',
  uninstall_failed: 'uninstall_failed',
  uninstall_blocked: 'uninstall_blocked',
  launcher_missing: 'launcher_missing',

  // 更新
  update_check_failed: 'update_check_failed',
  update_unavailable: 'update_unavailable',
  update_denied: 'update_denied',
  update_manifest_missing: 'update_manifest_missing',
  feed_invalid: 'update_format_invalid',
  update_format_invalid: 'update_format_invalid',
  no_asset: 'update_asset_missing',
  update_asset_missing: 'update_asset_missing',
  download_failed: 'update_download_failed',
  update_download_failed: 'update_download_failed',
  download_stalled: 'update_download_stalled',
  update_download_stalled: 'update_download_stalled',
  download_timeout: 'update_download_timeout',
  update_download_timeout: 'update_download_timeout',

  // 其他
  unsupported_url: 'unsupported_url',
  open_failed: 'open_failed',
  vault_write_failed: 'vault_write_failed'
}

function isErrorCode(value: string): value is ErrorCode {
  return Object.prototype.hasOwnProperty.call(ERROR_TABLE, value)
}

/** 把任意来源的错误码收敛成统一 key；认不出来一律归到 unknown（原文案只留日志） */
export function normalizeErrorCode(raw?: string | number | null): ErrorCode {
  if (raw === undefined || raw === null) return 'unknown'
  const key = String(raw).trim().toLowerCase()
  if (!key) return 'unknown'
  if (isErrorCode(key)) return key

  const alias = ALIASES[key]
  if (alias) return alias

  // 网关有时只给裸状态码或 http_5xx 一类兜底
  if (/^5\d\d$/.test(key) || /^http_5\d\d$/.test(key)) return 'server_error'
  if (/^(4\d\d|http_4\d\d)$/.test(key)) return 'unknown'
  return 'unknown'
}

/** 取错误码对应的人话；未知码回退到 unknown 的文案 */
export function errorCopy(raw?: string | number | null): ErrorCopy & { code: ErrorCode } {
  const code = normalizeErrorCode(raw)
  return { code, ...ERROR_TABLE[code] }
}

/** 只要文案的快捷方式 */
export function errorText(raw?: string | number | null): string {
  return errorCopy(raw).text
}

/** 这个错误能不能原地点一次「重试」解决 */
export function isRetryable(raw?: string | number | null): boolean {
  return errorCopy(raw).retryable
}

/**
 * IPC 返回值的统一收口：
 *   - ok === false 的对象：code 换成人话对应的 key，message 换成映射文案，补 retryable
 *   - 用户主动取消（cancelled === true）原样返回：取消不是失败，
 *     不能给它安上「操作没有成功」的文案，否则界面会弹一个假报错
 *   - 其余原样返回（成功结果里的 message 是操作结果说明，不需要映射）
 */
export function withErrorCopy<T>(value: T): T {
  if (!value || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  if (record.ok !== false) return value
  // 取消是正常结果，不该被改写成失败文案
  if (record.cancelled === true) return value

  const copy = errorCopy(typeof record.code === 'string' ? record.code : undefined)
  // detail 只给日志用：跨进程前剥掉，避免哪天被界面顺手渲染出去
  const { detail: _detail, ...rest } = record
  return { ...rest, code: copy.code, message: copy.text, retryable: copy.retryable } as T
}
