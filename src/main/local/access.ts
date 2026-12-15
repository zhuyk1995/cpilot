import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { chmod, mkdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type {
  AccessSnapshot,
  AccessWriteInput,
  AccessWriteOutcome,
  LocalTargetId
} from '../../shared/local'
import { writeFileAtomic } from './atomic.ts'
import { errorText } from '../../shared/errors.ts'
import { SELF_MANAGED_TARGETS } from '../../shared/provision.ts'
import { recordAccessWrite } from './access-writes.ts'
import { createBackup, recordCreatedFile } from './backup.ts'
import {
  applyJsonString,
  applyManagedEnv,
  readJsonString,
  readManagedEnv
} from './json.ts'
import {
  applyManagedToml,
  applyTomlTopLevel,
  readManagedToml,
  readTomlTopLevel
} from './toml.ts'
import { CLAUDE_DATA_DIRS, findTarget } from './targets.ts'

export interface AccessReadOptions {
  /** Electron userData：保留以兼容调用侧；读取本机配置不需要它 */
  userDataDir?: string
}

/**
 * 接入配置读写：每个应用一个适配器，只碰自己那几个键，其余字节原样保留。
 *
 * 已在本机实测的落点（2026-11-27）：
 *   claude-code  ~/.claude/settings.json           env.ANTHROPIC_BASE_URL / env.ANTHROPIC_AUTH_TOKEN / model
 *   chatgpt      ~/.codex/config.toml              [model_providers.OpenAI].base_url / model / [shell_environment_policy.set]
 *   claude       %LOCALAPPDATA%\Claude-3p\configLibrary\<appliedId>.json
 *                inferenceGatewayBaseUrl / inferenceGatewayApiKey / inferenceProvider
 *
 * Claude 桌面端的密钥由应用自身加密保存（__sealed__:v1: 前缀），读不到明文，
 * 因此只能回传「已配置」与网关地址，尾号以本地保管的密钥为准。
 */

const SEALED_PREFIX = '__sealed__:v1:'

export function claudeSettingsPath(): string {
  const home = homedir()
  const candidates = [join(home, '.claude', 'settings.json'), join(home, '.claude', 'settings.local.json')]
  return candidates.find((path) => existsSync(path)) ?? candidates[0]
}

export function codexConfigPath(): string {
  return join(homedir(), '.codex', 'config.toml')
}

interface ClaudeLibrary {
  metaPath: string
  entryPath: string
}

/** 找到 Claude 桌面端当前生效的 provider 配置（configLibrary/_meta.json 的 appliedId） */
export function claudeLibrary(): ClaudeLibrary | undefined {
  for (const dir of CLAUDE_DATA_DIRS) {
    const libraryDir = join(dir, 'configLibrary')
    const metaPath = join(libraryDir, '_meta.json')
    if (!existsSync(metaPath)) continue

    try {
      const meta = JSON.parse(readFileSyncSafe(metaPath) ?? '{}') as {
        appliedId?: string
        entries?: Array<{ id: string; name?: string }>
      }
      const id = meta.appliedId ?? meta.entries?.[0]?.id
      if (!id) continue
      const entryPath = join(libraryDir, `${id}.json`)
      if (!existsSync(entryPath)) continue
      return { metaPath, entryPath }
    } catch {
      continue
    }
  }
  return undefined
}

function readFileSyncSafe(path: string): string | undefined {
  try {
    // 只在探测路径时做一次短读，同步可接受；失败一律当空
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

function tailOf(token: string | undefined): string | undefined {
  if (!token || token.startsWith(SEALED_PREFIX)) return undefined
  const trimmed = token.trim()
  return trimmed.length >= 4 ? trimmed.slice(-4) : undefined
}

/**
 * DeepSeek / AIGC Studio 的模型与密钥在应用内填写，Onekit 不代写。
 * （Loop / CallFans Lite 已支持写入，见下方各自的适配器。）
 */
function readSelfManaged(label: string): AccessSnapshot {
  return {
    configured: false,
    method: '应用内设置',
    note: `模型信息请在 ${label} 应用内填写`
  }
}

/** Loop 的模型配置：~/.loop/settings.json（Tauri 应用自己生成，没有注释） */
export function loopSettingsPath(): string {
  return join(homedir(), '.loop', 'settings.json')
}

/** CallFans Lite 的 AI 机器人模型配置：~/.callfans/config/ai-models.json（Java 后端写入，无注释） */
export function callfansModelsPath(): string {
  return join(homedir(), '.callfans', 'config', 'ai-models.json')
}

/** Loop / Lite 的 provider 地址都以 /v1 结尾（OpenAI 兼容前缀），平台网关本身不带 */
function withV1(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  return /\/v1$/.test(trimmed) ? trimmed : `${trimmed}/v1`
}

interface LoopSettings {
  providers?: Record<string, { apiKey?: string; baseUrl?: string }>
  models?: Record<string, { provider?: string } | undefined>
}

/** Loop 当前模型实际使用的 provider；没有模型时退回 loop / 第一个 */
function loopProviderId(settings: LoopSettings): string | undefined {
  const fromModel = Object.values(settings.models ?? {}).find(
    (item) => item?.provider && settings.providers?.[item.provider]
  )?.provider
  if (fromModel) return fromModel
  if (settings.providers?.['loop']) return 'loop'
  return Object.keys(settings.providers ?? {})[0]
}

/** Loop 是否已写入密钥：看它模型引用的那个 provider 的 apiKey */
function readLoop(): AccessSnapshot {
  const path = loopSettingsPath()
  if (!existsSync(path)) {
    return { configured: false, method: 'Loop 设置', configPath: path, note: '先打开一次 Loop，再点「重新检测」' }
  }
  const settings = JSON.parse(readFileSync(path, 'utf8')) as LoopSettings
  const id = loopProviderId(settings)
  const provider = id ? settings.providers?.[id] : undefined
  return {
    configured: Boolean(provider?.apiKey?.trim()),
    baseUrl: provider?.baseUrl,
    tokenTail: tailOf(provider?.apiKey),
    configPath: path,
    method: 'Loop 设置'
  }
}

interface CallfansAiModel {
  id?: string
  name?: string
  provider?: string
  baseUrl?: string
  model?: string
  apiKey?: string
}

interface CallfansAiConfig {
  activeId?: string | null
  voiceId?: string | null
  models?: CallfansAiModel[]
}

/** CallFans Lite 是否已写入密钥：任意一个模型条目带 apiKey 即视为已配置 */
function readCallfansLite(): AccessSnapshot {
  const path = callfansModelsPath()
  if (!existsSync(path)) {
    return { configured: false, method: '应用内设置', configPath: path, note: '先打开一次 CallFans Lite 并添加模型' }
  }
  const config = JSON.parse(readFileSync(path, 'utf8')) as CallfansAiConfig
  const models = config.models ?? []
  const active = models.find((item) => item.id && item.id === config.activeId)
  const hit = active ?? models.find((item) => item.apiKey?.trim()) ?? models[0]
  return {
    configured: models.some((item) => Boolean(item.apiKey?.trim())),
    baseUrl: hit?.baseUrl,
    model: hit?.model,
    tokenTail: tailOf(hit?.apiKey),
    configPath: path,
    method: '应用内设置'
  }
}

/**
 * DeepSeek Harness（dsh）的接入落点：
 *   <DSH_HOME>/.credentials.yaml  凭据引用（version: 1 + refs）
 *   <DSH_HOME>/cordis.patch.yml   插件配置覆盖（把官方 provider 的 baseURL 指到平台网关）
 * DSH_HOME 默认 ~/.dsh，可用环境变量 DSH_HOME 覆盖。
 */
export function dshHomePath(): string {
  return process.env['DSH_HOME'] || join(homedir(), '.dsh')
}

export function dshCredentialsPath(): string {
  return join(dshHomePath(), '.credentials.yaml')
}

export function dshPatchPath(): string {
  return join(dshHomePath(), 'cordis.patch.yml')
}

/** 凭据文档里 refs 段下的一个引用值 */
function readCredentialRef(text: string, ref: string): string | undefined {
  const lines = text.split(/\r?\n/)
  let inRefs = false
  for (const line of lines) {
    if (/^refs:\s*$/.test(line)) {
      inRefs = true
      continue
    }
    if (/^\S/.test(line)) inRefs = false
    if (!inRefs) continue
    const match = new RegExp(`^\\s{2}${ref}:\\s*(.+?)\\s*$`).exec(line)
    if (match) return match[1].replace(/^["']|["']$/g, '')
  }
  return undefined
}

/** patch 里第一个 baseURL（Harness 的 patch 是按行整体替换，这里只用于读取结果） */
function patchBaseUrl(text: string): string | undefined {
  return /baseURL:\s*["']?([^"'\s#]+)/.exec(text)?.[1]
}

/** DeepSeek Harness：已存 DEEPSEEK_API_KEY 且端点已指到平台网关才算「已配置」 */
function readDeepseek(): AccessSnapshot {
  const patchPath = dshPatchPath()
  const credPath = dshCredentialsPath()
  const hasPatch = existsSync(patchPath)
  const patch = hasPatch ? (readFileSyncSafe(patchPath) ?? '') : ''
  const credential = existsSync(credPath) ? readCredentialRef(readFileSyncSafe(credPath) ?? '', 'DEEPSEEK_API_KEY') : undefined
  const baseUrl = patchBaseUrl(patch)
  const onPlatform = Boolean(baseUrl && /api\.callfansai\.com/i.test(baseUrl))
  const note = !hasPatch
    ? '先打开一次 DeepSeek Harness，再点「重新检测」'
    : credential && !onPlatform
      ? '已存密钥，但端点仍指向官方 API'
      : undefined
  return {
    configured: Boolean(credential) && onPlatform,
    baseUrl,
    tokenTail: tailOf(credential),
    configPath: hasPatch ? patchPath : credPath,
    method: 'Harness 设置',
    note
  }
}

/** 读某个目标的接入态；任何解析失败都降级为空态，不抛错打断整页检测 */
export async function readAccess(
  targetId: LocalTargetId,
  options: AccessReadOptions = {}
): Promise<AccessSnapshot> {
  try {
    if (targetId === 'claude-code') return await readClaudeCode()
    if (targetId === 'chatgpt') return await readChatGpt()
    if (targetId === 'deepseek') return readDeepseek()
    if (targetId === 'loop') return readLoop()
    if (targetId === 'callfans-lite') return readCallfansLite()
    if (targetId === 'aigc-studio') return readSelfManaged('AIGC Studio')
    return await readClaudeDesktop()
  } catch {
    return {
      configured: false,
      note: '配置读取失败，请点「重新检测」再试一次'
    }
  }
}

async function readClaudeCode(): Promise<AccessSnapshot> {
  const path = claudeSettingsPath()
  if (!existsSync(path)) return { configured: false, configPath: path, method: 'Claude Code 设置' }

  const content = await readFile(path, 'utf8')
  const env = readManagedEnv(content, ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'])
  const baseUrl = env['ANTHROPIC_BASE_URL']
  const tokenTail = tailOf(env['ANTHROPIC_AUTH_TOKEN'])

  return {
    configured: Boolean(baseUrl || tokenTail),
    baseUrl,
    tokenTail,
    model: readJsonString(content, 'model'),
    configPath: path,
    method: 'Claude Code 设置'
  }
}

async function readChatGpt(): Promise<AccessSnapshot> {
  const path = codexConfigPath()
  if (!existsSync(path)) return { configured: false, configPath: path, method: 'Codex 配置' }

  const content = await readFile(path, 'utf8')
  const provider = readTomlTopLevel(content, 'model_provider') ?? 'OpenAI'
  const providerValues = readManagedToml(content, ['name', 'base_url'], `model_providers.${provider}`)
  const env = readManagedToml(content, ['OPENAI_API_KEY', 'ANTHROPIC_AUTH_TOKEN'])
  const baseUrl = providerValues['base_url']
  const tokenTail = tailOf(env['OPENAI_API_KEY']) ?? tailOf(env['ANTHROPIC_AUTH_TOKEN'])

  return {
    configured: Boolean(baseUrl || tokenTail),
    baseUrl,
    tokenTail,
    model: readTomlTopLevel(content, 'model'),
    configPath: path,
    method: 'Codex 配置'
  }
}

async function readClaudeDesktop(): Promise<AccessSnapshot> {
  const library = claudeLibrary()
  if (!library) {
    return {
      configured: false,
      method: '桌面端网关',
      note: '请先打开一次 Claude，然后点「重新检测」'
    }
  }

  const entry = JSON.parse(await readFile(library.entryPath, 'utf8')) as {
    inferenceProvider?: string
    inferenceGatewayBaseUrl?: string
    inferenceGatewayApiKey?: string
  }

  const baseUrl = entry.inferenceGatewayBaseUrl
  const sealed = Boolean(entry.inferenceGatewayApiKey?.startsWith(SEALED_PREFIX))

  return {
    configured: entry.inferenceProvider === 'gateway' && Boolean(baseUrl),
    baseUrl,
    tokenTail: tailOf(entry.inferenceGatewayApiKey),
    configPath: library.entryPath,
    method: '桌面端网关',
    note: sealed ? '密钥已由应用自身保存' : undefined
  }
}

interface WritePlan {
  path: string
  before: string
  after: string
  /** 回读校验：拿写入后的内容，返回问题描述或 undefined */
  verify: (written: string) => string | undefined
  method: string
}

// 只校验受管键：applyManagedEnv 是定点字符串替换，其余字节本就不会被重写。
// 「受管容器外逐字节未变」的比对按单容器假设写成，ChatGPT 有两个受管段、
// Claude Code 还有根级 model，泛化成本高于收益，故不在此处做。
function planClaudeCode(input: AccessWriteInput, before: string): WritePlan {
  const path = claudeSettingsPath()
  let after = applyManagedEnv(before, {
    ANTHROPIC_BASE_URL: input.baseUrl,
    ANTHROPIC_AUTH_TOKEN: input.token
  })
  if (input.model) after = applyJsonString(after, 'model', input.model)

  return {
    path,
    before,
    after,
    method: 'Claude Code 设置',
    verify: (written) => {
      const env = readManagedEnv(written, ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'])
      if (env['ANTHROPIC_BASE_URL'] !== input.baseUrl) return '网关地址回读不一致'
      if (env['ANTHROPIC_AUTH_TOKEN'] !== input.token) return '密钥回读不一致'
      if (input.model && readJsonString(written, 'model') !== input.model) return '默认模型回读不一致'
      return undefined
    }
  }
}

// 同上：两个受管段（model_providers.* 与 shell_environment_policy.set）都走定点替换。
function planChatGpt(input: AccessWriteInput, before: string): WritePlan {
  const path = codexConfigPath()
  const provider = before ? (readTomlTopLevel(before, 'model_provider') ?? 'OpenAI') : 'OpenAI'
  const section = `model_providers.${provider}`

  // env_key 让 Codex 明确从环境变量取密钥；密钥本身写进 shell_environment_policy.set
  let after = applyManagedToml(before, { base_url: input.baseUrl, env_key: 'OPENAI_API_KEY' }, section)
  after = applyManagedToml(after, { OPENAI_API_KEY: input.token }, 'shell_environment_policy.set')
  if (input.model) after = applyTomlTopLevel(after, 'model', input.model)

  return {
    path,
    before,
    after,
    method: 'Codex 配置',
    verify: (written) => {
      const values = readManagedToml(written, ['base_url', 'env_key'], section)
      if (values['base_url'] !== input.baseUrl) return '网关地址回读不一致'
      if (values['env_key'] !== 'OPENAI_API_KEY') return '密钥环境变量名回读不一致'
      const env = readManagedToml(written, ['OPENAI_API_KEY'])
      if (env['OPENAI_API_KEY'] !== input.token) return '密钥回读不一致'
      if (input.model && readTomlTopLevel(written, 'model') !== input.model) return '默认模型回读不一致'
      return undefined
    }
  }
}

async function planClaudeDesktop(input: AccessWriteInput): Promise<WritePlan> {
  const library = claudeLibrary()
  if (!library) {
    throw new Error('请先打开一次 Claude，然后点「重新检测」')
  }

  const before = await readFile(library.entryPath, 'utf8')
  let after = applyJsonString(before, 'inferenceProvider', 'gateway')
  after = applyJsonString(after, 'inferenceGatewayAuthScheme', 'bearer')
  after = applyJsonString(after, 'inferenceGatewayBaseUrl', input.baseUrl)
  // 桌面端会对密钥再做一次系统加密；这里写入原文并由其首次启动时接管
  after = applyJsonString(after, 'inferenceGatewayApiKey', input.token)

  return {
    path: library.entryPath,
    before,
    after,
    method: '桌面端网关',
    verify: (written) => {
      const parsed = JSON.parse(written) as Record<string, unknown>
      if (parsed['inferenceGatewayBaseUrl'] !== input.baseUrl) return '网关地址回读不一致'
      if (parsed['inferenceGatewayApiKey'] !== input.token) return '密钥回读不一致'
      return undefined
    }
  }
}

/**
 * Loop：写它当前模型引用的 provider 的 apiKey 与 baseUrl。
 *
 * 这两个文件都是应用自己生成的 JSON（无注释、无手写格式），
 * 所以用 parse→stringify 改写；Claude/Codex 那种用户手写配置仍走定点替换。
 */
function planLoop(input: AccessWriteInput, before: string): WritePlan {
  const path = loopSettingsPath()
  const settings = (before.trim() ? JSON.parse(before) : { version: 1, providers: {} }) as LoopSettings
  settings.providers ??= {}
  const id = loopProviderId(settings) ?? 'loop'
  settings.providers[id] ??= {}
  const provider = settings.providers[id]
  provider.apiKey = input.token
  provider.baseUrl = withV1(input.baseUrl)

  const after = `${JSON.stringify(settings, null, 2)}\n`
  return {
    path,
    before,
    after,
    method: 'Loop 设置',
    verify: (written) => {
      const parsed = JSON.parse(written) as LoopSettings
      const current = parsed.providers?.[id]
      if (current?.apiKey !== input.token) return '密钥回读不一致'
      if (current?.baseUrl !== withV1(input.baseUrl)) return '网关地址回读不一致'
      return undefined
    }
  }
}

/** 没有默认模型时无法新建条目：交给调用方提示「先在设置里选模型」 */
const LITE_NO_MODEL = 'LITE_NO_MODEL'

/** CallFans Lite：写 ~/.callfans/config/ai-models.json 里那个模型的 apiKey 与 baseUrl */
function planCallfansLite(input: AccessWriteInput, before: string): WritePlan {
  const path = callfansModelsPath()
  const config = (before.trim()
    ? JSON.parse(before)
    : { activeId: null, voiceId: null, models: [] }) as CallfansAiConfig
  const models = (config.models ??= [])

  let hit =
    models.find((item) => item.baseUrl && /^https:\/\/api\.callfansai\.com/i.test(item.baseUrl)) ??
    models.find((item) => item.apiKey?.trim()) ??
    models[0]

  if (!hit) {
    if (!input.model?.trim()) throw new Error(LITE_NO_MODEL)
    hit = {
      id: randomUUID().replace(/-/g, '').slice(0, 8),
      name: 'CallFans AI',
      provider: 'openai',
      baseUrl: withV1(input.baseUrl),
      model: input.model,
      apiKey: input.token
    }
    models.push(hit)
  } else {
    hit.apiKey = input.token
    hit.baseUrl = withV1(input.baseUrl)
    hit.name ||= 'CallFans AI'
    hit.provider ||= 'openai'
    if (!hit.model && input.model) hit.model = input.model
    if (!hit.model) throw new Error(LITE_NO_MODEL)
  }

  if (!config.activeId || !models.some((item) => item.id === config.activeId)) {
    config.activeId = hit.id ?? null
  }

  const after = `${JSON.stringify(config, null, 2)}\n`
  const id = hit.id
  return {
    path,
    before,
    after,
    method: '应用内设置',
    verify: (written) => {
      const parsed = JSON.parse(written) as CallfansAiConfig
      const item = (parsed.models ?? []).find((entry) => entry.id === id)
      if (item?.apiKey !== input.token) return '密钥回读不一致'
      return undefined
    }
  }
}

/**
 * DeepSeek Harness 一次写两个文件（凭据 + provider 端点覆盖），要一起成功或一起回滚：
 *   .credentials.yaml   refs.DEEPSEEK_API_KEY
 *   cordis.patch.yml    对 llm-deepseek 行把 baseURL 指到平台网关
 * patch 是按行整体替换 config，用户已经手写过 llm-deepseek 行时不猜他的意图，直接拒绝。
 */
async function writeDeepseek(
  input: AccessWriteInput,
  options: { userDataDir: string }
): Promise<AccessWriteOutcome> {
  const credPath = dshCredentialsPath()
  const patchPath = dshPatchPath()
  const baseUrl = input.baseUrl.trim().replace(/\/+$/, '')
  const current = readDeepseek()
  if (current.configured && current.baseUrl === baseUrl && current.tokenTail === tailOf(input.token)) {
    return { ok: true, configPath: current.configPath, state: current, changed: false }
  }
  if (!existsSync(patchPath)) {
    return {
      ok: false,
      code: 'not_configurable',
      message: 'DeepSeek Harness 还没生成配置；先打开一次应用，再回来点「打开」'
    }
  }
  const credBefore = existsSync(credPath) ? await readFile(credPath, 'utf8') : ''
  const patchBefore = await readFile(patchPath, 'utf8')
  if (/^\s*-\s*id:\s*llm-deepseek\b/m.test(patchBefore)) {
    return {
      ok: false,
      code: 'not_configurable',
      message: 'DeepSeek 已有自定义端点配置，Onekit 不覆盖；请在应用内手动选择平台模型'
    }
  }

  let credAfter = `version: 1\nrefs:\n  DEEPSEEK_API_KEY: ${input.token}\n`
  if (credBefore.trim()) {
    const lines = credBefore.split(/\r?\n/)
    const refsAt = lines.findIndex((line) => /^refs:\s*$/.test(line))
    if (refsAt < 0) {
      return { ok: false, code: 'config_parse_failed', message: errorText('config_parse_failed') }
    }
    let replaced = false
    for (let index = refsAt + 1; index < lines.length; index++) {
      if (/^\S/.test(lines[index])) break
      if (/^\s{2}DEEPSEEK_API_KEY:/.test(lines[index])) {
        lines[index] = `  DEEPSEEK_API_KEY: ${input.token}`
        replaced = true
        break
      }
    }
    if (!replaced) lines.splice(refsAt + 1, 0, `  DEEPSEEK_API_KEY: ${input.token}`)
    credAfter = lines.join('\n')
  }
  const patchAfter = `${patchBefore.replace(/\s*$/, '')}\n\n- id: llm-deepseek\n  config:\n    baseURL: ${baseUrl}\n`

  let backupId: string | undefined
  try {
    if (existsSync(credPath)) {
      backupId = (
        await createBackup({
          userDataDir: options.userDataDir,
          targetId: 'deepseek',
          sourcePath: credPath,
          managedKeys: { tokenTail: tailOf(input.token) ?? '' }
        })
      ).backupId
    }
    await createBackup({
      userDataDir: options.userDataDir,
      targetId: 'deepseek',
      sourcePath: patchPath,
      managedKeys: { baseUrl }
    })
    await mkdir(dirname(credPath), { recursive: true })
    await writeFileAtomic(credPath, credAfter)
    await writeFileAtomic(patchPath, patchAfter)
    if (process.platform !== 'win32') {
      await chmod(credPath, 0o600).catch(() => undefined)
      await chmod(patchPath, 0o600).catch(() => undefined)
    }
    const writtenCred = readCredentialRef(await readFile(credPath, 'utf8'), 'DEEPSEEK_API_KEY')
    const writtenPatch = patchBaseUrl(await readFile(patchPath, 'utf8'))
    const problem =
      writtenCred !== input.token
        ? '密钥回读不一致'
        : writtenPatch !== baseUrl
          ? '网关地址回读不一致'
          : undefined
    if (problem) {
      await writeFileAtomic(credPath, credBefore)
      await writeFileAtomic(patchPath, patchBefore)
      return { ok: false, code: 'verify_failed', message: errorText('verify_failed'), detail: problem }
    }
    if (!credBefore) {
      await recordCreatedFile({ userDataDir: options.userDataDir, targetId: 'deepseek', sourcePath: credPath })
    }
  } catch (error) {
    await writeFileAtomic(credPath, credBefore).catch(() => undefined)
    await writeFileAtomic(patchPath, patchBefore).catch(() => undefined)
    return {
      ok: false,
      code: 'write_failed',
      message: errorText('write_failed'),
      detail: error instanceof Error ? error.message : String(error)
    }
  }
  return { ok: true, configPath: patchPath, backupId, state: await readAccess('deepseek'), changed: true }
}

/**
 * 写入接入配置：算新内容 → 备份 → 原子写 → 回读校验 → 失败回滚。
 * 值未变化时不写盘、不产生新备份（幂等）。
 */
async function writeAccessInner(
  input: AccessWriteInput,
  options: { userDataDir: string }
): Promise<AccessWriteOutcome> {
  if (!input.baseUrl.trim()) {
    return { ok: false, code: 'missing_settings', message: errorText('missing_settings') }
  }
  if (!findTarget(input.targetId)) {
    return { ok: false, code: 'app_not_found', message: errorText('app_not_found') }
  }

  // 自管理应用（DeepSeek / Loop / AIGC Studio）的模型与密钥在应用内填写，Onekit 不改写它的配置文件
  if (SELF_MANAGED_TARGETS.includes(input.targetId)) {
    return { ok: false, code: 'not_configurable', message: errorText('not_configurable') }
  }

  if (!input.token.trim()) return { ok: false, code: 'no_key', message: errorText('no_key') }

  if (input.targetId === 'deepseek') return writeDeepseek(input, options)

  let plan: WritePlan
  try {
    if (input.targetId === 'claude-code') {
      const path = claudeSettingsPath()
      plan = planClaudeCode(input, existsSync(path) ? await readFile(path, 'utf8') : '')
    } else if (input.targetId === 'chatgpt') {
      const path = codexConfigPath()
      plan = planChatGpt(input, existsSync(path) ? await readFile(path, 'utf8') : '')
    } else if (input.targetId === 'claude') {
      plan = await planClaudeDesktop(input)
    } else if (input.targetId === 'loop') {
      const path = loopSettingsPath()
      plan = planLoop(input, existsSync(path) ? await readFile(path, 'utf8') : '')
    } else if (input.targetId === 'callfans-lite') {
      const path = callfansModelsPath()
      plan = planCallfansLite(input, existsSync(path) ? await readFile(path, 'utf8') : '')
    } else {
      // 新增目标必须先在这里显式登记；绝不默认落到 Claude 桌面端的写入器
      return { ok: false, code: 'not_configurable', message: errorText('not_configurable') }
    }
  } catch (error) {
    // CallFans Lite 还没有任何模型时不能凭空造一个模型名
    if (error instanceof Error && error.message === LITE_NO_MODEL) {
      return {
        ok: false,
        code: 'missing_settings',
        message: '请先在「设置 → 模型」里选择一个默认模型，再写入密钥'
      }
    }
    return {
      ok: false,
      code: 'config_parse_failed',
      message: errorText('config_parse_failed'),
      detail: error instanceof Error ? error.message : String(error)
    }
  }

  if (plan.after === plan.before) {
    return { ok: true, configPath: plan.path, state: await readAccess(input.targetId), changed: false }
  }

  const existed = existsSync(plan.path)
  let backupId: string | undefined

  try {
    if (existed) {
      const backup = await createBackup({
        userDataDir: options.userDataDir,
        targetId: input.targetId,
        sourcePath: plan.path,
        managedKeys: { baseUrl: input.baseUrl, tokenTail: tailOf(input.token) ?? '' }
      })
      backupId = backup.backupId
    }

    await mkdir(dirname(plan.path), { recursive: true })
    await writeFileAtomic(plan.path, plan.after)

    // Loop / CallFans Lite 自己按 0600 校验密钥文件；写入后保持同样的权限
    if (
      (input.targetId === 'loop' || input.targetId === 'callfans-lite') &&
      process.platform !== 'win32'
    ) {
      await chmod(plan.path, 0o600).catch(() => undefined)
    }

    const problem = plan.verify(await readFile(plan.path, 'utf8'))
    if (problem) {
      await writeFileAtomic(plan.path, plan.before)
      return { ok: false, code: 'verify_failed', message: errorText('verify_failed'), detail: problem }
    }

    // 原先没有这个文件：校验通过后登记「接入时新建」，卸载时才删得掉
    if (!existed) {
      await recordCreatedFile({
        userDataDir: options.userDataDir,
        targetId: input.targetId,
        sourcePath: plan.path
      })
    }
  } catch (error) {
    if (existed) await writeFileAtomic(plan.path, plan.before).catch(() => undefined)
    return {
      ok: false,
      code: 'write_failed',
      message: errorText('write_failed'),
      detail: error instanceof Error ? error.message : String(error)
    }
  }

  return {
    ok: true,
    configPath: plan.path,
    backupId,
    state: await readAccess(input.targetId),
    changed: true
  }
}

/**
 * 写入接入配置（对外唯一入口）。
 *
 * 除写入本身，还记下「我们什么时候写过这个目标」——详情页要靠它和进程启动时间比，
 * 才能回答「这次运行到底读到新配置没有」。只有真正改动了配置才记：
 * 幂等命中时磁盘上本来就是同一份内容，再记时间会让一个早已运行的实例被误提示重启。
 */
export async function writeAccess(
  input: AccessWriteInput,
  options: { userDataDir: string }
): Promise<AccessWriteOutcome> {
  const result = await writeAccessInner(input, options)
  if (result.ok && result.changed) {
    await recordAccessWrite(options.userDataDir, input.targetId, new Date().toISOString())
  }
  return result
}
