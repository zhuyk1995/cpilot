import assert from 'node:assert/strict'
import test from 'node:test'
import { base64ToHex, parseChatgptCatalog } from './chatgpt-feed.ts'

/**
 * 商店目录的真实形状（截取到需要的字段）：
 * Product → DisplaySkuAvailabilities[] → Sku.Properties.Packages[]
 * 同一产品会同时挂着 x64 与 arm64 两个包，混用会装出跑不起来的版本。
 */
function catalog(packages: Array<Record<string, unknown>>): unknown {
  return {
    Product: {
      DisplaySkuAvailabilities: [
        { Sku: { Properties: { Packages: packages.slice(0, 1) } } },
        { Sku: { Properties: { Packages: packages.slice(1) } } }
      ]
    }
  }
}

const X64_HASH = 'e0c287fb14ba150802b63814d632e6cd5288b362dddbd5b85c9d4317ebe22bff'
const ARM_HASH = '7a901ed55306f4f65cf4be896fb22a5dc6f5969138a15d4499e4ed4c1e6da9aa'

const toBase64 = (hex: string): string => Buffer.from(hex, 'hex').toString('base64')

const PAYLOAD = catalog([
  {
    PackageFullName: 'OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0',
    HashAlgorithm: 'SHA256',
    Hash: toBase64(X64_HASH),
    MaxDownloadSizeInBytes: 727816422
  },
  {
    PackageFullName: 'OpenAI.Codex_26.1201.5006.0_arm64__2p2nqsd0c76g0',
    HashAlgorithm: 'SHA256',
    Hash: toBase64(ARM_HASH),
    MaxDownloadSizeInBytes: 751645368
  }
])

const WIN = { platform: 'win32', arch: 'x64' } as const
const WIN_ARM = { platform: 'win32', arch: 'arm64' } as const

test('按架构取包：x64 拿 x64，arm64 拿 arm64，直链版本号来自包全名', () => {
  const x64 = parseChatgptCatalog(PAYLOAD, WIN)
  assert.equal(x64?.version, '26.1201.5006.0')
  assert.equal(
    x64?.downloadUrl,
    'https://persistent.oaistatic.com/codex-app-prod/releases/26.1201.5006.0/ChatGPT-x64.msix'
  )
  assert.equal(x64?.sha256, X64_HASH)
  assert.equal(x64?.sizeHint, '约 694MB')

  const arm = parseChatgptCatalog(PAYLOAD, WIN_ARM)
  assert.equal(arm?.downloadUrl.endsWith('ChatGPT-arm64.msix'), true)
  assert.equal(arm?.sha256, ARM_HASH)
})

test('版本号或摘要缺失时不硬凑：没有 SHA256 就退化成不校验', () => {
  const noHash = catalog([
    { PackageFullName: 'OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0', HashAlgorithm: 'MD5', Hash: 'x' }
  ])
  const release = parseChatgptCatalog(noHash, WIN)
  assert.equal(release?.version, '26.1201.5006.0')
  assert.equal(release?.sha256, undefined)
  assert.equal(release?.sizeHint, undefined)
})

test('目录形状不对或只有别的架构时返回 undefined，不抛错', () => {
  assert.equal(parseChatgptCatalog(undefined, WIN), undefined)
  assert.equal(parseChatgptCatalog({}, WIN), undefined)
  assert.equal(parseChatgptCatalog({ Product: { DisplaySkuAvailabilities: 'x' } }, WIN), undefined)
  assert.equal(parseChatgptCatalog(catalog([{ PackageFullName: 'OpenAI.Codex_1.0.0_arm64__x' }]), WIN), undefined)
})

test('base64 摘要转十六进制；长度不对时返回 undefined', () => {
  assert.equal(base64ToHex(toBase64(X64_HASH)), X64_HASH)
  assert.equal(base64ToHex('AAAA'), undefined)
})
