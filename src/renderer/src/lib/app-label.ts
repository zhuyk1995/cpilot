/**
 * 应用 id → 展示名。
 *
 * 接口返回的 sourceApp 是原始 id（claude / claude-code / aigc-studio），
 * 直接摆到界面上就是技术词。侧边栏、概览筛选、请求明细共用这一份，
 * 平台新增应用时只改这里（未收录的 id 原样显示，不会吞掉）。
 */
const APP_LABEL: Record<string, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  'claude-code': 'Claude Code',
  deepseek: 'DeepSeek',
  loop: 'Loop',
  'aigc-studio': 'AIGC Studio',
  'callfans-lite': 'CallFans Lite'
}

export function appLabel(id: string): string {
  if (!id) return ''
  return APP_LABEL[id] ?? id
}

/** 接口不支持 groupBy=app 时的兜底选项：保持最早支持的那三个 */
export const FALLBACK_FILTER_IDS = ['claude', 'chatgpt', 'claude-code'] as const
