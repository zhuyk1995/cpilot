/**
 * 主进程与渲染进程共用的 API 类型。
 * 只放纯类型与纯函数，不引入 Node 或 Electron 依赖。
 */

export interface ModelInfo {
  id: string
  /** 友好名（如 gpt-image-2.5-flare → gpt-image-2.5），展示优先用它 */
  family: string
  ownedBy: string
  protocol: string
  mode: string
  /** 平台对该模型的统一折扣，null 表示按账户自身折扣 */
  discountRatio: number | null
}

export interface ModelCatalog {
  updatedAt: string
  /** 价目表原价币种，恒为 USD */
  currency: string
  creditsPerUsd: number
  models: ModelInfo[]
}

export interface ModelCatalogResult {
  ok: boolean
  catalog?: ModelCatalog
  code?: string
  message?: string
}

/** 展示名：有 family 用 family，没有就退回原始 id（未知模型不吞掉） */
export function displayModelName(id: string, catalog: ModelCatalog | null | undefined): string {
  if (!catalog) return id
  const hit = catalog.models.find((model) => model.id === id)
  return hit && hit.family ? hit.family : id
}
