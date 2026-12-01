/**
 * 模型展示名：平台 /public/models 与网关 /v1/models 返回的都是内部 id
 * （claude-opus-5-5-c-max、gpt-image-2.5-flare 这类），直接摆到界面上没人看得懂。
 *
 * 这里只做「按规则可读化」，不改写 id 本身——写进各应用配置的必须仍是原始 id。
 * 规则：品牌词表 → 版本号合并（5-5 → 5.5）→ 加速/渠道后缀（-c-max → C-Max）→ 未知原样返回。
 */

interface BrandRule {
  pattern: RegExp
  brand: string
}

/** 顺序敏感：更具体的放前面（gpt-image 先于 gpt、qwen-audio 先于 qwen） */
const BRANDS: BrandRule[] = [
  { pattern: /^claude[-\s]?/i, brand: 'Claude' },
  { pattern: /^gpt-image[-\s]?/i, brand: 'GPT Image' },
  { pattern: /^gpt[-\s]?/i, brand: 'GPT' },
  { pattern: /^gemini[-\s]?/i, brand: 'Gemini' },
  { pattern: /^deepseek[-\s]?/i, brand: 'DeepSeek' },
  { pattern: /^qwen-audio[-\s]?/i, brand: 'Qwen Audio' },
  { pattern: /^qwen-image[-\s]?/i, brand: 'Qwen Image' },
  { pattern: /^qwen[-\s]?/i, brand: 'Qwen' },
  { pattern: /^glm[-\s]?/i, brand: 'GLM' },
  { pattern: /^minimax[-\s]?/i, brand: 'MiniMax' },
  { pattern: /^seedance[-\s]?/i, brand: 'Seedance' },
  { pattern: /^seedream[-\s]?/i, brand: 'Seedream' },
  { pattern: /^wan[-\s]?/i, brand: 'Wan' }
]

/** 需要整体大写的缩写 */
const ACRONYMS = new Set(['vl', 'asr', 'tts', 'gcp', 'api', 'ui', 'sdk', 'ml'])

function capitalize(token: string): string {
  const lower = token.toLowerCase()
  if (ACRONYMS.has(lower)) return lower.toUpperCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

function formatRest(rest: string): string {
  const tokens = rest.split('-').filter(Boolean)
  const parts: string[] = []

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]

    // 连续数字段是版本号：5-5 → 5.5、6-1 → 6.1
    if (/^\d+$/.test(token)) {
      let version = token
      while (index + 1 < tokens.length && /^\d+$/.test(tokens[index + 1])) {
        version += `.${tokens[index + 1]}`
        index += 1
      }
      parts.push(version)
      continue
    }

    // 渠道/加速后缀：-c-max、-c-pro、-c-gcp
    if (token === 'c' && index + 1 < tokens.length) {
      parts.push(`C-${capitalize(tokens[index + 1])}`)
      index += 1
      continue
    }

    parts.push(capitalize(token))
  }

  return parts.join(' ')
}

/** claude-opus-5-5-c-max → Claude Opus 5.5 C-Max；无法识别品牌时原样返回 id */
export function modelDisplayName(id: string): string {
  const trimmed = id.trim()
  if (!trimmed) return ''

  for (const rule of BRANDS) {
    const match = rule.pattern.exec(trimmed)
    if (!match) continue
    const rest = trimmed.slice(match[0].length)
    if (!rest) return rule.brand
    const formatted = formatRest(rest)
    return formatted ? `${rule.brand} ${formatted}` : rule.brand
  }

  return trimmed
}

/** 模型类型的人话说明（网关 /v1/models 不返回 mode，能拿到就显示） */
export function modelKindLabel(mode: string | undefined): string {
  switch (mode) {
    case 'image_generation':
      return '图像'
    case 'video_generation':
      return '视频'
    case 'audio_transcription':
      return '语音转文字'
    case 'audio_speech':
      return '文字转语音'
    case 'realtime':
      return '实时语音'
    default:
      return '对话'
  }
}
