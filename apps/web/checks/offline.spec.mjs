import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { analyzePastedOpportunity } from '../src/features/workspace/analyzer-adapter.ts'
import { routes } from '../src/app/routes.ts'
import { workerHarness } from './worker-harness.mjs'

const files = [['/index.html', ['text/html']], ['/assets/entry-test.js', ['text/javascript']], ['/app.webmanifest', ['application/manifest+json']]]
const fixture = { version: 'test', pages: [routes.home.path, routes.reviews.path, routes.extension.path, routes.terms.path], assets: files }
const worker = `const OFFLINE = ${JSON.stringify(fixture)};\n${await readFile(new URL('../offline-worker.js', import.meta.url), 'utf8')}`

function asset(url, { contentType, cacheControl, responseURL = url }) {
  const headers = { 'content-type': contentType }
  if (cacheControl) headers['cache-control'] = cacheControl
  const result = new Response(`public build asset: ${url}`, { headers })
  Object.defineProperty(result, 'url', { value: responseURL })
  return result
}

test('the offline worker precaches only anonymous public artifacts and reloads the clean scanner route', async () => {
  let online = true
  const harness = workerHarness(worker, { network: async (input) => {
    if (!online) throw new TypeError('offline')
    const url = typeof input === 'string' ? input : input.url
    const mime = files.find(([path]) => path === new URL(url).pathname)?.[1][0] ?? 'text/html'
    return asset(url, { contentType: mime })
  } })
  await harness.caches.open('unrelated-cache')
  await harness.caches.open('internproof-public-shell-old')
  await harness.lifecycle('install')
  await harness.lifecycle('activate')
  assert.equal(harness.claimed, true)
  assert.deepEqual([...harness.data.keys()].sort(), ['internproof-public-shell-test', 'unrelated-cache'])
  for (const { input, init } of harness.requests) {
    assert.ok(input.startsWith('https://preview.example/'))
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.equal(init.mode, 'same-origin')
  }
  assert.match(await (await harness.request('/', { mode: 'navigate' })).text(), /example\/$/u)
  online = false
  for (const path of fixture.pages) {
    assert.match(await (await harness.request(path, { mode: 'navigate' })).text(), /\/index\.html$/u)
  }
  assert.match(await (await harness.request('/assets/entry-test.js')).text(), /entry-test\.js$/u)
  const excerpt = 'For this internship, please pay a registration fee to apply.'
  const result = analyzePastedOpportunity(excerpt)
  assert.equal(result.kind, 'payment demand')
  assert.equal(excerpt.slice(result.evidence.start, result.evidence.end), result.evidence.text)

  const observed = harness.requests.length
  for (const [path, options] of [
    ['/api/v1/account', {}], ['/v1/reports/status', {}], ['/v1/reports/events', {}],
    ['/workspace/complaints', { mode: 'navigate' }], ['/workspace/privacy', { mode: 'navigate' }],
    ['/downloads/internproof-chromium-preview.zip', {}], ['/index.html?secret=fixture', {}],
    ['/workspace/reviews?source=sensitive', { mode: 'navigate' }], ['https://remote.example/index.html', {}],
    ['/index.html', { headers: { Authorization: 'Bearer example' } }], ['/index.html', { headers: { Range: 'bytes=0-4' } }],
    ['/index.html', { method: 'POST' }], ['blob:https://preview.example/fixture', {}],
  ]) {
    assert.equal(harness.request(path, options), undefined, path)
  }
  assert.equal(harness.requests.length, observed, 'worker must not handle these requests')
  assert.equal(harness.data.get('internproof-public-shell-test').size, files.length, 'runtime requests never extend the allowlist')
})

test('a misconfigured shell install fails closed on private/no-store, wrong type or redirected content', async () => {
  for (const behavior of ['private', 'no-store', 'wrong-mime', 'redirect']) {
    const harness = workerHarness(worker, { network: async (url) => asset(url, {
      contentType: behavior === 'wrong-mime' ? 'text/html' : files.find(([path]) => new URL(url).pathname === path)[1][0],
      cacheControl: behavior === 'private' || behavior === 'no-store' ? `max-age=0, ${behavior}` : undefined,
      responseURL: behavior === 'redirect' ? 'https://preview.example/api/private' : url,
    }) })
    await assert.rejects(harness.lifecycle('install'), /Invalid public shell asset/u)
    assert.equal(harness.data.size, 0, behavior)
    assert.equal(harness.claimed, false)
  }
})
