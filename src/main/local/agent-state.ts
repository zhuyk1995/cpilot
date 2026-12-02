import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * CPilot 自己的「agent 配置」：网关默认值、密钥、登录会话，以及旧版留下的接入档案。
 * 卸载时必须一起清掉，否则重装后会带着上一把密钥/上一套网关地址。
 *
 * 日志与备份目录不动：日志用来排查，备份留着还能人工回滚。
 */
const STATE_FILES = ['gateway.json', 'vault.bin', 'auth.bin']
const STATE_DIRS = ['apps']

export interface AgentStateCleanup {
  removed: string[]
}

export async function clearAgentState(userDataDir: string): Promise<AgentStateCleanup> {
  const removed: string[] = []

  for (const file of STATE_FILES) {
    const path = join(userDataDir, file)
    if (!existsSync(path)) continue
    await rm(path, { force: true })
    removed.push(file)
  }

  for (const dir of STATE_DIRS) {
    const path = join(userDataDir, dir)
    if (!existsSync(path)) continue
    await rm(path, { recursive: true, force: true })
    removed.push(`${dir}/`)
  }

  return { removed }
}
