/**
 * 诊断包内容组装与脱敏。
 *
 * 原则：**先脱敏再落盘**，不是「打包后再过滤」——诊断包会离开本机，
 * 一旦带出完整密钥或邮箱就没有补救机会。
 *
 * 脱敏对象（按风险从高到低）：
 *   1. API Key（sk-… / 长 hex）：只留首 3 末 4，中间固定替换为 ****
 *   2. 邮箱：本地部分只留首字符，域名保留（用于判断是不是同一平台）
 *   3. 手机号：中间 4 位打码
 *   4. Windows 用户目录：C:\Users\<name> → C:\Users\<user>，避免暴露真实姓名
 *   5. 常见凭证字段名（token/password/secret）：值一律替换
 */

export interface RedactOptions {
  /** 用户名替换成这个占位符，默认 <user> */
  userPlaceholder?: string
}

/**
 * Windows 用户目录：反斜杠与正斜杠两种写法都要覆盖。
 * 只认 `\` 会漏掉 JSON 里常见的 `C:/Users/xxx`（Electron 的 path.join 在 Windows 上也返回 /），
 * 这正是第一次实测漏网的那条；分隔符允许重复（拼接或转义有时会留下 `//`）。
 */
const USER_DIR = /([A-Za-z]:[\\/]+Users[\\/]+)([^\\/\s"']+)/gi

/** 邮箱：a***@example.com */
function maskEmail(value: string): string {
  return value.replace(/([A-Za-z0-9._%+-])([A-Za-z0-9._%+-]*)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, (_m, first, _rest, domain) => `${first}***@${domain}`)
}

/** 手机号：138****8000（支持 +86 前缀） */
function maskPhone(value: string): string {
  return value.replace(/(\+?86)?(1[3-9]\d)(\d{4})(\d{4})/g, (_m, prefix, head, _mid, tail) => `${prefix ?? ''}${head}****${tail}`)
}

/**
 * 密钥：形如 sk-xxxx / sk-ant-xxx / 32 位以上连续 hex。
 * 保留首 3 末 4，其余替换——够客服核对「是不是同一把」，不足以复原。
 */
function maskKeys(value: string): string {
  return value
    .replace(/\b(sk-[A-Za-z0-9_-]{12,})/g, (match) => `${match.slice(0, 5)}****${match.slice(-4)}`)
    .replace(/\b([A-Fa-f0-9]{32,})\b/g, (match) => `${match.slice(0, 4)}****${match.slice(-4)}`)
}

/** JSON 里 key 名敏感时，整个值替换（防止 key 格式变化导致漏网） */
const SENSITIVE_KEY = /("(?:[A-Za-z0-9_]*(?:token|password|passwd|secret|apikey|api_key|authorization)[A-Za-z0-9_]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi

export function redact(text: string, options: RedactOptions = {}): string {
  const placeholder = options.userPlaceholder ?? '<user>'
  let out = text
  out = out.replace(USER_DIR, (_m, prefix) => `${prefix}${placeholder}`)
  out = out.replace(SENSITIVE_KEY, '$1"****"')
  out = maskKeys(out)
  out = maskEmail(out)
  out = maskPhone(out)
  return out
}

/** 诊断包里绝不允许出现的东西：打包前最后一道自检 */
export function assertNoSecrets(text: string): string[] {
  const problems: string[] = []
  if (/\bsk-[A-Za-z0-9_-]{20,}\b/.test(text)) problems.push('疑似完整密钥')
  if (/\b[A-Fa-f0-9]{40,}\b/.test(text)) problems.push('疑似长哈希/密钥')
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text.replace(/[A-Za-z]\*\*\*@/g, '')))
    problems.push('疑似完整邮箱')
  if (/[A-Za-z]:[\\/]+Users[\\/]+(?!<user>)[^\\/\s"']+/i.test(text)) problems.push('疑似真实用户名路径')
  return problems
}
