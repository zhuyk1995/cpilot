/**
 * 诊断包内容组装与脱敏。
 *
 * 原则：**先脱敏再落盘**，不是「打包后再过滤」——诊断包会离开本机，
 * 一旦带出完整密钥或邮箱就没有补救机会。
 *
 * 脱敏对象（按风险从高到低）：
 *   1. API Key（sk-… / Bearer 令牌 / JWT / 长 hex）：只留首尾，中间固定替换为 ****
 *   2. 键值对形式的凭证（token=xxx / password: xxx）：值一律替换
 *   3. 邮箱：本地部分只留首字符，域名保留（用于判断是不是同一平台）
 *   4. 手机号：中间 4 位打码
 *   5. 用户目录：Windows C:\Users\<name>、macOS /Users/<name>、Linux /home/<name>
 *      统一替换为 <user>，避免暴露真实姓名
 *
 * 新增日志来源时，必须同步在 bundle.test.ts 里补一条含该来源的脱敏用例——
 * 规则漏一条，就是把用户敏感信息打进 zip。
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

/**
 * POSIX 用户目录：macOS 的 /Users/<name>、Linux 的 /home/<name>。
 * 之前只认盘符路径，这两个平台上的用户名会原样进包（macOS 是正式支持的目标）。
 *
 * 判定「后面这段是用户名而不是普通路径」的依据：
 *   - 排除常见非用户名的首段（page / list / api / static …），避免 `/home/page` 这类
 *     普通路径被误伤——脱敏误判同样不可接受，会让日志失去可读性；
 *   - 前面不能紧跟 `:` 或词字符，避免重复处理 `C:/Users/…` 与 URL 路径。
 * 宁可少判（漏一个少见路径名）也不能错判（把正常日志洗花）。
 */
const POSIX_HOME = /(?<![\w.:])(\/(?:Users|home)\/)([^/\s"']+)/g
/** 看起来是「目录段」而非用户名的词：这些不替换，避免误伤普通路径 */
const NOT_A_USERNAME = new Set([
  'page',
  'pages',
  'list',
  'index',
  'api',
  'static',
  'assets',
  'public',
  'share',
  'local',
  'bin',
  'lib',
  'etc',
  'tmp',
  'var',
  'opt',
  'src',
  'dist',
  'out',
  'docs',
  'help',
  'login',
  'logout',
  'settings',
  'config'
])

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

/**
 * 非 sk- 前缀的令牌：`Authorization: Bearer eyJ…`、JWT 本体。
 * 日志里出现最多的是这两种，靠 sk- 规则一条都盖不住。
 */
function maskTokens(value: string): string {
  return value
    .replace(/\b(Bearer\s+)([A-Za-z0-9._~+/-]{16,}=*)/gi, '$1****')
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
      (match) => `${match.slice(0, 4)}****${match.slice(-4)}`
    )
}

/** JSON 里 key 名敏感时，整个值替换（防止 key 格式变化导致漏网） */
const SENSITIVE_KEY = /("(?:[A-Za-z0-9_]*(?:token|password|passwd|secret|apikey|api_key|authorization)[A-Za-z0-9_]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi

/**
 * 非 JSON 的键值对：`ANTHROPIC_AUTH_TOKEN=sk-…`、`refresh_token: xxx`、`apiKey=xxx`。
 * 值的格式无法穷举（每个平台不一样），所以按「字段名命中就整值替换」处理。
 *
 * 例外一：sk- 开头的值交给 maskKeys 保留首尾——客服核对「是不是同一把密钥」靠它，
 *          整值抹掉反而让诊断包失去排障价值。
 * 例外二：值本身是 Bearer / 已打码的内容时跳过——`Authorization: Bearer <jwt>`
 *          必须由 maskTokens 先把令牌吃掉，否则这里只会抹掉 "Bearer" 这个词，
 *          JWT 本体原样留下（真实踩到过的泄漏路径）。
 */
const KV_SECRET = /\b([\w-]*(?:token|password|passwd|secret|api[_-]?key|authorization|apikey)[\w-]*\s*[=:]\s*)([^\s,;&"']{6,})/gi

export function redact(text: string, options: RedactOptions = {}): string {
  const placeholder = options.userPlaceholder ?? '<user>'
  let out = text
  out = out.replace(USER_DIR, (_m, prefix) => `${prefix}${placeholder}`)
  out = out.replace(POSIX_HOME, (_m, prefix: string, name: string) =>
    NOT_A_USERNAME.has(name.toLowerCase()) ? _m : `${prefix}${placeholder}`
  )
  out = out.replace(SENSITIVE_KEY, '$1"****"')
  // 令牌先于键值对处理：见 KV_SECRET 的例外二
  out = maskTokens(out)
  out = out.replace(KV_SECRET, (_m, prefix: string, value: string) => {
    if (/^sk-/i.test(value)) return `${prefix}${value}`
    if (/^(?:\*+|Bearer)$/i.test(value)) return _m
    return `${prefix}****`
  })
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
  if (/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(text))
    problems.push('疑似 JWT')
  if (/\bBearer\s+(?!\*{4})[A-Za-z0-9._~+/-]{16,}/i.test(text)) problems.push('疑似 Bearer 令牌')
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text.replace(/[A-Za-z]\*\*\*@/g, '')))
    problems.push('疑似完整邮箱')
  // 手机号：打码后是 138****8000，不会出现 11 位连续数字
  if (/(?<!\d)1[3-9]\d{9}(?!\d)/.test(text)) problems.push('疑似完整手机号')
  if (/(?:[A-Za-z]:[\\/]+Users[\\/]|\/(?:Users|home)\/)(?!<user>)[^\\/\s"']+/i.test(text))
    problems.push('疑似真实用户名路径')
  return problems
}
