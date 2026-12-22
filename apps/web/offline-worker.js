/* Build injects OFFLINE: an immutable allowlist of public artifact paths, types and offline routes. */
const cachePrefix = 'internproof-public-shell-'
const cacheName = `${cachePrefix}${OFFLINE.version}`
const assetTypes = new Map(OFFLINE.assets)
const pages = new Set(OFFLINE.pages)
const origin = self.location.origin

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(cacheName)
      // Never use a visitor's authenticated session to populate a static cache.
      const responses = await Promise.all(OFFLINE.assets.map(async ([path, types]) => {
        const url = new URL(path, origin).href
        const response = await fetch(url, { cache: 'reload', credentials: 'omit', mode: 'same-origin', redirect: 'error' })
        const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
        const policy = response.headers.get('cache-control') ?? ''
        if (response.status !== 200 || response.url !== url || !types.includes(contentType) || /(?:^|,)\s*(?:private|no-store)\b/i.test(policy)) {
          throw new Error('Invalid public shell asset')
        }
        return [url, response]
      }))
      for (const [url, response] of responses) await cache.put(url, response)
    } catch (error) {
      await caches.delete(cacheName)
      throw error
    }
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(cachePrefix) && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== origin || url.search || request.headers.has('authorization') || request.headers.has('range')) return

  if (request.mode === 'navigate') {
    if (!pages.has(url.pathname)) return
    event.respondWith(fetch(request).catch(async () => {
      const shell = await (await caches.open(cacheName)).match(`${origin}/index.html`)
      return shell ?? Response.error()
    }))
    return
  }

  // No runtime writes. API calls, credentials, export blobs and all other URLs bypass this worker.
  if (!assetTypes.has(url.pathname)) return
  event.respondWith((async () => (await (await caches.open(cacheName)).match(url.href)) ?? fetch(request))())
})
