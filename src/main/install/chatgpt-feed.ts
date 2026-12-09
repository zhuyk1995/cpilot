/**
 * ChatGPT 桌面端的版本检查：OpenAI 没有公布「最新版」JSON，
 * 安装包地址形如 `persistent.oaistatic.com/codex-app-prod/releases/<版本>/ChatGPT-<架构>.msix`，
 * 旧版本会被删掉（上一个版本号直接 404），所以**必须**先拿到当前版本才能拼出直链。
 *
 * 版本与摘要取自微软商店的官方目录（displaycatalog）：这是 OpenAI 自己上架的分发包，
 * 里面的 `PackageFullName` 就是 `OpenAI.Codex_<版本>_<架构>`，`Hash` 是 SHA256（base64），
 * 与 winget 清单里的摘要逐位一致（26.1201.5006.0 → e0c287fb…）。
 * 目录接口在国内外都可达（`downloads.claude.ai` 那种按地区封锁的情况这里没有）。
 *
 * 解析逻辑是纯函数，网络失败时调用方沿用清单里的静态条目。
 */
import { isNewerVersion } from '../../shared/update.ts'
import { currentEnv, type TargetEnv } from './platform.ts'

/** 微软商店目录里 ChatGPT（OpenAI.Codex）的产品 ID */
export const CHATGPT_STORE_PRODUCT_ID = '9PLM9XGG6VKS'

const CATALOG_URL = (id: string): string =>
  `https://displaycatalog.mp.microsoft.com/v7.0/products/${id}?market=US&languages=en-us&deviceFamily=Windows.Desktop`

/** 安装包的托管前缀：版本目录下就是 `ChatGPT-<架构>.msix` */
const DOWNLOAD_BASE = 'https://persistent.oaistatic.com/codex-app-prod/releases'

export interface ChatgptRelease {
  version: string
  downloadUrl: string
  sha256?: string
  sizeHint?: string
}

/**
 * 从目录响应里挖出 Packages 数组
 * （层级是 Product → DisplaySkuAvailabilities[] → Sku → Properties → Packages[]）
 */
function readPackages(payload: unknown): unknown[] {
  if (typeof payload !== 'object' || payload === null) return []
  if (!('Product' in payload)) return []
  const product = payload.Product
  if (typeof product !== 'object' || product === null) return []
  if (!('DisplaySkuAvailabilities' in product)) return []
  const availabilities = product.DisplaySkuAvailabilities
  if (!Array.isArray(availabilities)) return []

  const out: unknown[] = []
  for (const availability of availabilities) {
    if (typeof availability !== 'object' || availability === null) continue
    if (!('Sku' in availability)) continue
    const sku = availability.Sku
    if (typeof sku !== 'object' || sku === null) continue
    if (!('Properties' in sku)) continue
    const properties = sku.Properties
    if (typeof properties !== 'object' || properties === null) continue
    if (!('Packages' in properties)) continue
    const packages = properties.Packages
    if (!Array.isArray(packages)) continue
    out.push(...packages)
  }
  return out
}

/** base64 的 SHA256 → 小写十六进制；格式不认识就返回 undefined，宁可退化成「不校验」 */
export function base64ToHex(value: string): string | undefined {
  const hex = Buffer.from(value, 'base64').toString('hex')
  return /^[0-9a-f]{64}$/.test(hex) ? hex : undefined
}

const sizeHintOf = (bytes: unknown): string | undefined => {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return undefined
  return `约 ${Math.round(value / 1024 ** 2)}MB`
}

/**
 * 按当前架构挑包。
 * 商店目录同时挂着 x64 与 arm64，混用会装出一个跑不起来的包，所以只认精确架构。
 */
export function parseChatgptCatalog(
  payload: unknown,
  env: TargetEnv = currentEnv()
): ChatgptRelease | undefined {
  let best: ChatgptRelease | undefined

  for (const item of readPackages(payload)) {
    if (typeof item !== 'object' || item === null) continue
    if (!('PackageFullName' in item) || typeof item.PackageFullName !== 'string') continue

    const matched = /^OpenAI\.Codex_([0-9][0-9.]*)_(x64|arm64)_/i.exec(item.PackageFullName)
    if (!matched) continue
    const version = matched[1].replace(/\.$/, '')
    const arch = matched[2].toLowerCase()
    if (arch !== env.arch) continue

    const hash = 'Hash' in item && typeof item.Hash === 'string' ? item.Hash : undefined
    const algorithm =
      'HashAlgorithm' in item && typeof item.HashAlgorithm === 'string'
        ? item.HashAlgorithm.toUpperCase()
        : ''
    const sha256 = algorithm === 'SHA256' && hash ? base64ToHex(hash) : undefined
    const bytes = 'MaxDownloadSizeInBytes' in item ? item.MaxDownloadSizeInBytes : undefined

    const candidate: ChatgptRelease = {
      version,
      downloadUrl: `${DOWNLOAD_BASE}/${version}/ChatGPT-${arch}.msix`,
      sha256,
      sizeHint: sizeHintOf(bytes)
    }
    // 同一架构可能重复出现（不同 SKU）：取版本更大的那个
    if (!best || isNewerVersion(candidate.version, best.version)) best = candidate
  }

  return best
}

let liveLookupEnabled = true
/** 单测里关掉网络，避免依赖外网 */
export function setChatgptFeedEnabled(enabled: boolean): void {
  liveLookupEnabled = enabled
}

export async function fetchChatgptRelease(
  env: TargetEnv = currentEnv(),
  fetchImpl: typeof fetch = fetch
): Promise<ChatgptRelease | undefined> {
  if (!liveLookupEnabled) return undefined
  try {
    const response = await fetchImpl(CATALOG_URL(CHATGPT_STORE_PRODUCT_ID), {
      signal: AbortSignal.timeout(6000)
    })
    if (!response.ok) return undefined
    return parseChatgptCatalog(await response.json(), env)
  } catch {
    return undefined
  }
}
