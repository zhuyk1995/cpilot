#!/usr/bin/env node
/**
 * 本地静态目录服务：用来在真正上传前，把「清单 + 安装包」这条链路跑通。
 *
 *   node scripts/serve-dl.mjs --dir dist --port 8899
 *   # 另开一个终端：
 *   CPILOT_UPDATE_FEED=http://127.0.0.1:8899/latest.json npm run dev
 *
 * 行为刻意贴近生产：json 不缓存、返回准确 Content-Length、支持 HEAD（curl -I 校验用）。
 */

import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'

function parseArgs(argv) {
  const args = { dir: 'dist', port: 8899 }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dir') args.dir = argv[++i]
    else if (argv[i] === '--port') args.port = Number(argv[++i])
  }
  return args
}

const { dir, port } = parseArgs(process.argv.slice(2))
const root = resolve(dir)

const TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.dmg': 'application/x-apple-diskimage',
  '.txt': 'text/plain; charset=utf-8'
}

const server = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0])
  // 只允许读 root 内的文件
  const target = normalize(join(root, urlPath))
  if (!target.startsWith(root)) {
    res.writeHead(403).end('forbidden')
    return
  }
  if (!existsSync(target) || !statSync(target).isFile()) {
    res.writeHead(404).end('not found')
    return
  }

  const stat = statSync(target)
  const ext = extname(target).toLowerCase()
  const headers = {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Content-Length': String(stat.size),
    'Accept-Ranges': 'bytes',
    'Cache-Control': ext === '.json' ? 'no-store' : 'public, max-age=31536000, immutable'
  }

  if (req.method === 'HEAD') {
    res.writeHead(200, headers).end()
    return
  }
  res.writeHead(200, headers)
  createReadStream(target).pipe(res)
})

server.listen(port, '127.0.0.1', () => {
  console.log(`更新目录：${root}`)
  console.log(`清单地址：http://127.0.0.1:${port}/latest.json`)
  console.log(`启动验证：CPILOT_UPDATE_FEED=http://127.0.0.1:${port}/latest.json npm run dev`)
})
