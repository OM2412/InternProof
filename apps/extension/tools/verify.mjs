import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { Script } from 'node:vm'
import { crc32 } from 'node:zlib'

const base = new URL('../', import.meta.url)
const output = new URL('dist/unpacked/', base)
const filename = 'internproof-chromium-preview.zip'
const names = ['content.js', 'manifest.json', 'mark.svg', 'popup.css', 'popup.html', 'popup.js', 'worker.js']
assert.deepEqual((await readdir(output)).sort(), names)
const files = new Map(await Promise.all(names.map(async (name) => [name, await readFile(new URL(name, output))])))
assert.deepEqual(files.get('manifest.json'), await readFile(new URL('manifest.json', base)))
const manifest = JSON.parse(files.get('manifest.json').toString('utf8'))
assert.equal(manifest.manifest_version, 3)
assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage'])
assert.deepEqual(manifest.background, { service_worker: 'worker.js' })
assert.equal(manifest.action.default_popup, 'popup.html')
assert.match(files.get('popup.html').toString('utf8'), /<script defer src="popup\.js"><\/script>/u)
assert.match(files.get('popup.css').toString('utf8'), /--emerald:/u)
for (const name of ['popup.js', 'worker.js', 'content.js']) {
  const body = files.get(name).toString('utf8')
  assert.ok(body.length > 100)
  new Script(body, { filename: name }) // Each bundle works as a classic script without module imports.
}
for (const name of ['content.js', 'worker.js']) assert.doesNotMatch(files.get(name).toString('utf8'), /\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/u)

const archive = await readFile(new URL(`dist/${filename}`, base))
const trailer = archive.length - 22
assert.equal(archive.readUInt32LE(trailer), 0x06054b50)
assert.equal(archive.readUInt16LE(trailer + 10), names.length)
let cursor = archive.readUInt32LE(trailer + 16)
for (const expected of names) {
  assert.equal(archive.readUInt32LE(cursor), 0x02014b50)
  const nameLength = archive.readUInt16LE(cursor + 28)
  const name = archive.toString('ascii', cursor + 46, cursor + 46 + nameLength)
  assert.equal(name, expected)
  const size = archive.readUInt32LE(cursor + 24)
  const checksum = archive.readUInt32LE(cursor + 16)
  const local = archive.readUInt32LE(cursor + 42)
  assert.equal(archive.readUInt32LE(local), 0x04034b50)
  assert.equal(archive.readUInt16LE(local + 8), 0)
  assert.equal(archive.readUInt16LE(local + 26), nameLength)
  assert.equal(archive.toString('ascii', local + 30, local + 30 + nameLength), name)
  const start = local + 30 + nameLength + archive.readUInt16LE(local + 28)
  const data = archive.subarray(start, start + size)
  assert.equal(crc32(data), checksum)
  assert.deepEqual(data, files.get(name))
  cursor += 46 + nameLength + archive.readUInt16LE(cursor + 30) + archive.readUInt16LE(cursor + 32)
}
assert.equal(cursor, trailer)
if (process.argv.includes('--website')) {
  assert.deepEqual(await readFile(new URL(`../web/dist/downloads/${filename}`, base)), archive)
  console.log('Website download matches the verified extension ZIP.')
}
console.log(`Verified manifest, classic scripts, and all ${names.length} archive entries.`)
