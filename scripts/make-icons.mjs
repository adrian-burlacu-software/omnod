#!/usr/bin/env node
// Draws the PWA icons from the pixel agent creature. Node built-ins only (zlib), no fonts.
// Usage: node scripts/make-icons.mjs   (writes public/icons/*.png)
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SPRITE, spritePixels } from '../app/utils/sprite.js'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')
const BG = [0x1a, 0x1b, 0x26] // tokyo-night surface-base
const FG = [0x7a, 0xa2, 0xf7] // tokyo-night accent

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

/** size px square; the sprite fills `fill` of the width, centred. */
function icon(size, fill) {
  const cols = SPRITE[0].length, rows = SPRITE.length
  const cell = Math.floor((size * fill) / cols)
  const ox = Math.floor((size - cell * cols) / 2)
  const oy = Math.floor((size - cell * rows) / 2)
  const on = new Set(spritePixels().map(([x, y]) => `${x},${y}`))
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1)
    raw[row] = 0 // filter: none
    for (let x = 0; x < size; x++) {
      const sx = Math.floor((x - ox) / cell), sy = Math.floor((y - oy) / cell)
      const c = x >= ox && y >= oy && on.has(`${sx},${sy}`) ? FG : BG
      raw.set(c, row + 1 + x * 3)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0 // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync(OUT, { recursive: true })
const files = {
  'icon-192.png': icon(192, 0.7),
  'icon-512.png': icon(512, 0.7),
  // Maskable: the creature stays inside the 80% safe circle.
  'icon-maskable-512.png': icon(512, 0.5),
  'apple-touch-icon.png': icon(180, 0.7),
}
for (const [name, buf] of Object.entries(files)) writeFileSync(join(OUT, name), buf)
console.log('wrote', Object.keys(files).map(f => 'public/icons/' + f).join(', '))
