import { runInNewContext } from 'node:vm'

export function workerHarness(script, { origin = 'https://preview.example', network } = {}) {
  const data = new Map()
  const handlers = new Map()
  const requests = []
  let claimed = false
  const caches = {
    keys: async () => [...data.keys()],
    delete: async (name) => data.delete(name),
    async open(name) {
      if (!data.has(name)) data.set(name, new Map())
      const entries = data.get(name)
      return {
        async put(url, response) { entries.set(url, response.clone()) },
        async match(url) { return entries.get(url)?.clone() },
      }
    },
  }
  runInNewContext(script, {
    self: { location: { origin }, clients: { async claim() { claimed = true } }, addEventListener: (type, handler) => handlers.set(type, handler) },
    fetch: (input, init) => { requests.push({ input, init }); return network(input, init) },
    caches, URL, Response,
  })
  return {
    data, requests, caches,
    get claimed() { return claimed },
    lifecycle(type) {
      let result
      handlers.get(type)({ waitUntil(value) { result = value } })
      return result
    },
    request(path, { mode = 'cors', method = 'GET', headers } = {}) {
      let result
      handlers.get('fetch')({
        request: { url: new URL(path, origin).href, mode, method, headers: new Headers(headers) },
        respondWith(value) { result = value },
      })
      return result
    },
  }
}
