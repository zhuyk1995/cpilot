import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { downloadToFile } from './download.ts'

const payload = Buffer.from('x'.repeat(64 * 1024) + 'cpilot-installer')

async function withServer(
  handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = createServer(handler)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  try {
    await run(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

test('正常下载：写满字节、校验 sha256、进度回调有终值', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-dl-'))
  const sha = createHash('sha256').update(payload).digest('hex')
  try {
    await withServer(
      (_req, res) => {
        res.writeHead(200, { 'content-length': String(payload.length) })
        res.end(payload)
      },
      async (baseUrl) => {
        let last = 0
        const outcome = await downloadToFile({
          url: `${baseUrl}/CPilot-Setup.exe`,
          destPath: join(dir, 'CPilot-Setup.exe'),
          expectedSize: payload.length,
          expectedSha256: sha,
          onProgress: (received) => {
            last = received
          }
        })
        assert.equal(outcome.ok, true)
        assert.equal(outcome.sha256, sha)
        assert.equal(last, payload.length)
        const written = await readFile(join(dir, 'CPilot-Setup.exe'))
        assert.equal(written.length, payload.length)
      }
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('内容被截断：判失败且不留下 .part 文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-dl-'))
  try {
    await withServer(
      (_req, res) => {
        // 声明长度大于实际发送，模拟连接中断
        res.writeHead(200, { 'content-length': String(payload.length) })
        res.end(payload.subarray(0, 100))
      },
      async (baseUrl) => {
        const dest = join(dir, 'CPilot-Setup.exe')
        const outcome = await downloadToFile({
          url: `${baseUrl}/CPilot-Setup.exe`,
          destPath: dest,
          expectedSize: payload.length
        })
        assert.equal(outcome.ok, false)
        await assert.rejects(readFile(dest))
        await assert.rejects(readFile(`${dest}.part`))
      }
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('sha256 不匹配：判失败并清理临时文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-dl-'))
  try {
    await withServer(
      (_req, res) => {
        res.writeHead(200, { 'content-length': String(payload.length) })
        res.end(payload)
      },
      async (baseUrl) => {
        const outcome = await downloadToFile({
          url: `${baseUrl}/a.exe`,
          destPath: join(dir, 'a.exe'),
          expectedSize: payload.length,
          expectedSha256: 'deadbeef'
        })
        assert.equal(outcome.ok, false)
        assert.equal(outcome.code, 'installer_verify_failed')
        assert.match(outcome.message ?? '', /重新下载/)
      }
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('404 映射为 not_found', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-dl-'))
  try {
    await withServer(
      (_req, res) => {
        res.writeHead(404)
        res.end('missing')
      },
      async (baseUrl) => {
        const outcome = await downloadToFile({
          url: `${baseUrl}/a.exe`,
          destPath: join(dir, 'a.exe')
        })
        assert.equal(outcome.ok, false)
        assert.equal(outcome.code, 'not_found')
      }
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('慢速但持续出数据：不会被超时打断（自家 HFS 带宽很低时是常态）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-dl-'))
  const chunk = Buffer.alloc(1024, 's')
  const rounds = 6
  try {
    await withServer(
      (_req, res) => {
        res.writeHead(200, { 'content-length': String(chunk.length * rounds) })
        let sent = 0
        const timer = setInterval(() => {
          res.write(chunk)
          sent += 1
          if (sent >= rounds) {
            clearInterval(timer)
            res.end()
          }
        }, 80)
      },
      async (baseUrl) => {
        const outcome = await downloadToFile({
          url: `${baseUrl}/slow.exe`,
          destPath: join(dir, 'slow.exe'),
          expectedSize: chunk.length * rounds,
          idleTimeoutMs: 400
        })
        assert.equal(outcome.ok, true)
        assert.equal((await readFile(join(dir, 'slow.exe'))).length, chunk.length * rounds)
      }
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('连上后长时间没有新字节：按停滞失败，且不留残余文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-dl-'))
  try {
    await withServer(
      (_req, res) => {
        res.writeHead(200, { 'content-length': '4096' })
        res.write(Buffer.alloc(64, 'x'))
        // 之后既不发数据也不结束，模拟链路卡死
      },
      async (baseUrl) => {
        const dest = join(dir, 'stalled.exe')
        const outcome = await downloadToFile({
          url: `${baseUrl}/stalled.exe`,
          destPath: dest,
          expectedSize: 4096,
          idleTimeoutMs: 300
        })
        assert.equal(outcome.ok, false)
        assert.equal(outcome.code, 'update_download_stalled')
        assert.match(outcome.message ?? '', /进展/)
        await assert.rejects(readFile(dest))
      }
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

/**
 * 回归：写流不可用时（磁盘满、路径被占、被安全软件锁）必须走失败分支。
 * 改造前这里会因为写流没有 error 监听，把 ERR_STREAM_DESTROYED / EISDIR
 * 冒成未捕获异常，主进程弹出「A JavaScript error occurred in the main process」。
 */
test('写盘失败：返回失败结果，不抛未捕获异常', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-dl-'))
  // 把目标路径指向一个已存在的目录：createWriteStream 会 EISDIR
  const blocked = join(dir, 'blocked')
  await mkdir(blocked, { recursive: true })

  try {
    await withServer(
      (_req, res) => {
        res.writeHead(200, { 'content-length': String(payload.length) })
        res.end(payload)
      },
      async (baseUrl) => {
        const result = await downloadToFile({
          url: `${baseUrl}/CPilot-Setup.exe`,
          destPath: blocked
        })
        assert.equal(result.ok, false)
        assert.equal(result.code, 'update_download_failed')
        assert.match(result.message ?? '', /重试/)
      }
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
