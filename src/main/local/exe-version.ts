import { execFile } from 'node:child_process'

/** 桌面端不提供 --version，只能读可执行文件元数据 */
export interface VersionCommand {
  command: string
  args: string[]
}

/** 从任意输出里抽出第一个版本号（ProductVersion 可能带后缀，如 1.4.2+abc） */
export function parseVersionString(raw: string): string | undefined {
  const match = /(\d+\.\d+(?:\.\d+)*)/.exec(raw)
  return match?.[1]
}

export function buildVersionCommand(targetPath: string, platform: NodeJS.Platform): VersionCommand {
  if (platform === 'darwin') {
    return {
      command: 'defaults',
      args: ['read', `${targetPath}/Contents/Info.plist`, 'CFBundleShortVersionString']
    }
  }

  if (platform === 'win32') {
    // 单引号包裹并转义，路径里有空格或引号也不会把命令拼坏
    const escaped = targetPath.replace(/'/g, "''")
    return {
      command: 'powershell.exe',
      args: [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(Get-Item -LiteralPath '${escaped}').VersionInfo.ProductVersion`
      ]
    }
  }

  return { command: 'echo', args: [] }
}

export async function readDesktopVersion(
  targetPath: string,
  platform: NodeJS.Platform = process.platform,
  execFileImpl: typeof execFile = execFile
): Promise<string | undefined> {
  const { command, args } = buildVersionCommand(targetPath, platform)

  return new Promise<string | undefined>((resolve) => {
    try {
      execFile(command, args, { timeout: 4000, windowsHide: true }, (error, stdout) => {
        if (error && !stdout) {
          resolve(undefined)
          return
        }
        resolve(parseVersionString(String(stdout ?? '')))
      })
    } catch {
      resolve(undefined)
    }
  })
}
