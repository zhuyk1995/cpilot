export const BRAND = {
  product: 'Onekit',
  /**
   * 标题栏与向导顶部的副标题。
   *
   * 必须与 `product` 不同：这两个位置都是「产品名 · 分隔线 · 副标题」的排版，
   * 品牌更名时把它一起改成 'Onekit'，界面上就渲染成了「Onekit | Onekit」。
   */
  tagline: 'Claude + GPT',
  windowTitle: 'Onekit',
  /** 平台名称统一用 Onekit；正式域名确定后只改这一处 */
  platformName: 'Onekit',
  platformDomain: 'onekit.app',
  version: '0.1.0'
} as const