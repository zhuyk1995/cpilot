import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect width="1024" height="1024" rx="228" fill="#C25A31"/>
  <path d="M634.7 336.7 A214 214 0 1 0 634.7 687.3" fill="none" stroke="#FFFFFF" stroke-width="92" stroke-linecap="round"/>
</svg>`

await mkdir('build', { recursive: true })
await sharp(Buffer.from(svg)).resize(1024, 1024).png().toFile('build/icon.png')
console.log('[gen-icon] build/icon.png generated')