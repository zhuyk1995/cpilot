import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import type { ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { downloadFile } from './download.ts'

const BODY = Buffer.from('installer-payload-'.repeat(64))

/** 起一个只服务一次请求的本地 HTTP 服务；handler 决定怎么回 */
async function serve(
  handler: (res: ServerResponse) => void
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((_req, res) => handler(res))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/pkg.exe`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-download-'))
  try {
    await run(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('完整下载：内容落盘、进度走到 100%', async () => {
  const server = await serve((res) => {
    res.writeHead(200, { 'content-length': String(BODY.length) })
    res.end(BODY)
  })
  try {
    await withTempDir(async (dir) => {
      const target = join(dir, 'pkg.exe')
      const result = await downloadFile(server.url, target, undefined, 'deepseek')
      assert.equal(result.received, BODY.length)
      assert.equal((await stat(target)).size, BODY.length)
      assert.equal((await readFile(target)).equals(BODY), true)
    })
  } finally {
    await server.close()
  }
})

test('响应长度比声明短：报 installer_incomplete 并删掉半截包', async () => {
  // 先 flushHeaders 让客户端拿到响应头，再在写完这一块之后立刻断开（事件驱动，不靠计时器）。
  const server = await serve((res) => {
    res.writeHead(200, { 'content-length': String(BODY.length) })
    res.flushHeaders()
    res.write(BODY.subarray(0, 1024), () => res.socket?.destroy())
  })
  try {
    await withTempDir(async (dir) => {
      const target = join(dir, 'pkg.exe')
      await assert.rejects(
        downloadFile(server.url, target, undefined, 'deepseek'),
        (error: unknown) => {
          assert.equal((error as { code?: string }).code, 'installer_incomplete')
          return true
        }
      )
      assert.equal(existsSync(target), false, '半截包必须删掉，否则下次复用会装坏')
    })
  } finally {
    await server.close()
  }
})

test('断点续传：已有前缀时只拉剩余字节', async () => {
  const half = Math.floor(BODY.length / 2)
  const ranges: Array<string | undefined> = []
  const server = await serve((res) => {
    const range = res.req.headers.range
    ranges.push(range)
    const start = range ? Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0) : 0
    res.writeHead(206, {
      'content-length': String(BODY.length - start),
      'content-range': `bytes ${start}-${BODY.length - 1}/${BODY.length}`
    })
    res.end(BODY.subarray(start))
  })
  try {
    await withTempDir(async (dir) => {
      const target = join(dir, 'pkg.exe')
      await writeFile(target, BODY.subarray(0, half))
      const result = await downloadFile(server.url, target, undefined, 'deepseek')
      assert.deepEqual(ranges, [`bytes=${half}-`])
      assert.equal(result.received, BODY.length)
      assert.equal((await readFile(target)).equals(BODY), true)
    })
  } finally {
    await server.close()
  }
})

/**
 * 下载失败要按原因分码，否则界面一律「安装没有完成」：
 * 用户不知道该查网络、该等一会儿，还是重试也没用。
 */
test('HTTP 4xx：报 installer_download_failed，不冒充网络问题', async () => {
  const server = await serve((res) => {
    res.writeHead(404)
    res.end('nope')
  })
  try {
    await withTempDir(async (dir) => {
      await assert.rejects(
        downloadFile(server.url, join(dir, 'pkg.exe'), undefined, 'aigc-studio'),
        (error: unknown) => {
          assert.equal((error as { code?: string }).code, 'installer_download_failed')
          return true
        }
      )
    })
  } finally {
    await server.close()
  }
})

test('HTTP 5xx：报 server_error（服务端的问题，等一会儿再试）', async () => {
  const server = await serve((res) => {
    res.writeHead(503)
    res.end('busy')
  })
  try {
    await withTempDir(async (dir) => {
      await assert.rejects(
        downloadFile(server.url, join(dir, 'pkg.exe'), undefined, 'aigc-studio'),
        (error: unknown) => {
          assert.equal((error as { code?: string }).code, 'server_error')
          return true
        }
      )
    })
  } finally {
    await server.close()
  }
})

test('连不上：报 network，界面提示查网络而不是「安装失败」', async () => {
  await withTempDir(async (dir) => {
    // 9 号端口（discard）本机没有监听，连接会被立即拒绝
    await assert.rejects(
      downloadFile('http://127.0.0.1:9/pkg.exe', join(dir, 'pkg.exe'), undefined, 'aigc-studio'),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, 'network')
        return true
      }
    )
  })
})
