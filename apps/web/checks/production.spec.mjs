import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import { preview } from 'vite'
import { routes } from '../src/app/routes.ts'
import { workerHarness } from './worker-harness.mjs'

const dist = new URL('../dist/', import.meta.url)

test('the built manifest, precache and local server support clean scanner reloads without caching private surfaces', async (t) => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  const shell = await readFile(new URL('index.html', dist), 'utf8')
  const manifest = await (await fetch(`${origin}/app.webmanifest`)).json()
  assert.equal(manifest.name, 'InternProof')
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.scope, '/')
  assert.match(shell, /rel="manifest" href="\/app\.webmanifest"/u)
  for (const [index, size] of [192, 512].entries()) {
    const icon = manifest.icons[index]
    assert.equal(icon.sizes, `${size}x${size}`)
    const response = await fetch(`${origin}${icon.src}`)
    assert.equal(response.headers.get('content-type'), 'image/png')
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a')
    assert.equal(bytes.readUInt32BE(16), size)
    assert.equal(bytes.readUInt32BE(20), size)
  }
  for (const route of Object.values(routes)) assert.equal(await (await fetch(`${origin}${route.path}`)).text(), shell, route.path)
  const scriptResponse = await fetch(`${origin}/sw.js`)
  assert.ok(scriptResponse.ok)
  const script = await scriptResponse.text()
  const config = JSON.parse(/^const OFFLINE = (.*);$/mu.exec(script)[1])
  assert.match(config.version, /^[a-f\d]{24}$/u)
  assert.deepEqual(config.pages, [routes.home.path, routes.reviews.path, routes.extension.path, routes.terms.path])
  const assets = new Set(config.assets.map(([path]) => path))
  for (const [, path] of shell.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/gu)) assert.ok(assets.has(path), path)
  const entryPath = /<script type="module"[^>]*src="([^"]+)"/u.exec(shell)[1]
  const entry = await (await fetch(`${origin}${entryPath}`)).text()
  assert.ok(entry.includes('Scan an opportunity'), 'canonical scanner is in the offline entry')
  const chunks = await readdir(new URL('assets/', dist))
  assert.ok(chunks.some((file) => /^complaint-page-.+\.js$/u.test(file)))
  for (const chunk of chunks.filter((file) => /^(complaint-page|reports-page|sync-page|research-page|mission-page)-/u.test(file))) assert.ok(!assets.has(`/assets/${chunk}`), chunk)
  assert.ok(!assets.has('/downloads/internproof-chromium-preview.zip'))
  assert.ok([...assets].every((path) => /^\/(?:index\.html$|assets\/|images\/|app[.-]|mark\.svg$)/u.test(path)))

  let connected = true
  const harness = workerHarness(script, { origin, network: (input, options) => {
    if (!connected) return Promise.reject(new TypeError('offline'))
    return fetch(input, options)
  } })
  await harness.lifecycle('install')
  await harness.lifecycle('activate')
  connected = false
  assert.equal(await (await harness.request(routes.reviews.path, { mode: 'navigate' })).text(), shell)
  assert.equal(await (await harness.request(entryPath)).text(), entry)
  assert.equal(harness.request(routes.complaints.path, { mode: 'navigate' }), undefined)
  assert.equal(harness.request('/v1/reports', { headers: { Authorization: 'Bearer test' } }), undefined)
  assert.equal(harness.data.get(`internproof-public-shell-${config.version}`).size, assets.size)
})
