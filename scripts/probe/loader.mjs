/**
 * ESM 加载钩子：把 `electron` 换成 probe 用的替身，并给省略扩展名的相对导入补 `.ts`。
 *
 * 用法：node --experimental-loader ./scripts/probe/loader.mjs ./scripts/probe/detect.mjs
 */
import { pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

export async function resolve(specifier, context, next) {
  if (specifier === 'electron') {
    return { url: pathToFileURL(join(here, 'electron-stub.mjs')).href, shortCircuit: true }
  }
  try {
    return await next(specifier, context)
  } catch (error) {
    // 仓库里有省略 .ts 的导入（tsc 能解析、node 不行），补上再试一次
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
      return await next(`${specifier}.ts`, context)
    }
    throw error
  }
}
