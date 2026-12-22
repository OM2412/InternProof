import { mkdir, writeFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const output = new URL('../icons/', import.meta.url)
const shield = [[16, 5.5], [24.5, 10], [24.5, 16.1], [24.2, 18], [23.4, 20], [22, 21.8], [19.8, 23.5], [16, 26.5], [12.2, 23.5], [10, 21.8], [8.6, 20], [7.8, 18], [7.5, 16.1], [7.5, 10], [16, 5.5]]
const check = [[11.7, 16], [14.5, 18.8], [20.4, 12.8]]
const background = [20, 36, 51]
const foreground = [70, 228, 176]
const strokeWidth = 2.4
const samples = 4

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

function render(size) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  header[9] = 2
  const stride = size * 3 + 1
  const pixels = Buffer.alloc(stride * size)
  const segments = [shield, check].flatMap((line) => line.slice(1).map((end, i) => [line[i], end]))
  const radius = strokeWidth / 2

  for (let y = 0; y < size; y++) {
    const row = y * stride
    for (let x = 0; x < size; x++) {
      let covered = 0
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const point = [(x + (sx + 0.5) / samples) * 32 / size, (y + (sy + 0.5) / samples) * 32 / size]
          if (segments.some(([start, end]) => distance(point, start, end) <= radius)) covered++
        }
      }
      const coverage = covered / (samples * samples)
      const offset = row + 1 + x * 3
      for (let channel = 0; channel < 3; channel++) {
        pixels[offset + channel] = Math.round(background[channel] * (1 - coverage) + foreground[channel] * coverage)
      }
    }
  }

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

export async function renderExtensionIcons() {
  await mkdir(fileURLToPath(output), { recursive: true })
  for (const size of [16, 32, 48, 128]) {
    await writeFile(new URL(`icon-${size}.png`, output), render(size))
  }
}
