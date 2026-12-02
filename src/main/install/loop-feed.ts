/**
 * Loop 的版本检查：分发目录没有 latest.json，只有一份 nginx 目录列表，
 * 所以从文件名里解析最新版本与下载地址。解析逻辑是纯函数，便于单测。
 *
 * 目录长这样：
 *   <li><a href='Loop_0.1.22_windows_x64-setup.exe'>Loop&#0095;0&#0046;1&#0046;22...</a></li>
 * 注意 href 里的文件名是明文，显示文本里可能有 HTML 实体，因此只从 href 取。
 */
import { LOOP_DOWNLOAD_DIR } from '../local/targets.ts'
import { isNewerVersion } from '../../shared/update.ts'

export interface LoopRelease {
  version: string
  fileName: string
  downloadUrl: string
}

/** 从目录 HTML 里解析出所有 Loop Windows 安装包，按版本取最大的一个 */
export function parseLoopDirectory(html: string, baseUrl = LOOP_DOWNLOAD_DIR): LoopRelease | undefined {
  const hrefs = /href\s*=\s*['"]([^'"]+)['"]/gi
  const filePattern = /^(Loop_(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)_windows_x64-setup\.exe)$/i
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`

  let best: LoopRelease | undefined
  let match: RegExpExecArray | null
  while ((match = hrefs.exec(html)) !== null) {
    const raw = match[1].split(/[?#]/)[0]
    const fileName = decodeURIComponent(raw).split('/').pop() ?? ''
    const parsed = filePattern.exec(fileName)
    if (!parsed) continue
    const release: LoopRelease = {
      version: parsed[2],
      fileName: parsed[1],
      downloadUrl: `${base}${encodeURIComponent(parsed[1])}`
    }
    if (!best || isNewerVersion(release.version, best.version)) best = release
  }
  return best
}

/** 测试里显式关掉网络查询，避免单测依赖外网 */
let liveLookupEnabled = true
export function setLoopFeedEnabled(enabled: boolean): void {
  liveLookupEnabled = enabled
}

/** 拉目录页；网络失败返回 undefined，调用方保留清单里写死的版本 */
export async function fetchLatestLoopRelease(fetchImpl: typeof fetch = fetch): Promise<LoopRelease | undefined> {
  if (!liveLookupEnabled) return undefined
  try {
    // HFS 默认返回 JS 渲染的壳页面，?get=basic 才是带文件名的静态目录页
    const response = await fetchImpl(`${LOOP_DOWNLOAD_DIR}?get=basic`, {
      signal: AbortSignal.timeout(6000)
    })
    if (!response.ok) return undefined
    return parseLoopDirectory(await response.text())
  } catch {
    return undefined
  }
}
