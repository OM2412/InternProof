import { writeFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'

// Render a padded shield/check from the existing mark so the maskable safe zone is clear.
const shield = [[16, 7], [23, 10.5], [23, 16.2], [22.2, 19.6], [19.8, 22.4], [16, 25], [12.2, 22.4], [9.8, 19.6], [9, 16.2], [9, 10.5], [16, 7]]
const check = [[12, 16], [14.7, 18.7], [20, 13.3]]
const background = [20, 36, 51]
const foreground = [70, 228, 176]

function distance(point, [ax, ay], [bx, by]) {
  const [x, y] = point
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy))
}

function pngChunk(name, payload) {
  const data = Buffer.concat([Buffer.from(name), payload])
  let crc = -1
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 * (crc & 1))
  }
  const length = Buffer.alloc(4)
  length.writeUInt32BE(payload.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE((crc ^ -1) >>> 0)
  return Buffer.concat([length, data, checksum])
}

for (const size of [192, 512]) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  header[9] = 2
  const stride = size * 3 + 1
  const pixels = Buffer.alloc(stride * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const point = [(x + 0.5) * 32 / size, (y + 0.5) * 32 / size]
    const nearest = Math.min(...[shield, check].flatMap((line) => line.slice(1).map((end, i) => distance(point, line[i], end))))
    const coverage = Math.max(0, Math.min(1, (0.8 - nearest) * size / 32 + 0.5))
    foreground.forEach((value, i) => { pixels[y * stride + x * 3 + 1 + i] = Math.round(background[i] + (value - background[i]) * coverage) })
  }
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(pixels, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))])
  await writeFile(new URL(`../public/app-${size}.png`, import.meta.url), png)
}
