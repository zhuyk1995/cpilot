import { useEffect, useState } from 'react'
import type { ModelCatalog } from '@shared/api'

/**
 * 模型价目表（匿名接口）。
 * 只用于把模型 id 映射成友好名与读折扣；拿不到时返回 null，界面回落原始 id。
 */
export function useModelCatalog(): ModelCatalog | null {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null)

  useEffect(() => {
    const api = window.cpilot?.api
    if (!api) return

    void api
      .models()
      .then((result) => {
        if (result.ok && result.catalog) setCatalog(result.catalog)
        else console.warn('[renderer] model catalog unavailable', result.code, result.message)
      })
      .catch((error: unknown) => console.warn('[renderer] model catalog failed', error))
  }, [])

  return catalog
}
