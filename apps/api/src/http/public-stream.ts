import type { FastifyInstance } from 'fastify'
import type { createCommunityService } from '../application/community-service.ts'
import { ApiError } from '../application/errors.ts'

export function streamCursor(value: unknown) {
  if (value === undefined || value === '') return null
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,15})$/u.test(value) || !Number.isSafeInteger(Number(value))) throw new ApiError('invalid')
  return Number(value)
}

export function aggregateEvent(type: 'reset' | 'aggregate', revision: number) {
  return `id: ${revision}\nevent: ${type}\ndata: ${JSON.stringify({ revision })}\n\n`
}

export function registerAggregateStream(app: FastifyInstance, service: ReturnType<typeof createCommunityService>) {
  const clients = new Set<() => void>()
  app.addHook('preClose', async () => { for (const stop of clients) stop() })
  app.get('/v1/intelligence/events', async (request, reply) => {
    await service.requireAvailable()
    let cursor = streamCursor(request.headers['last-event-id'])
    if (clients.size >= 32) throw new ApiError('rate_limited')
    const raw = reply.raw
    reply.hijack()
    for (const [name, value] of Object.entries(reply.getHeaders())) if (value !== undefined) raw.setHeader(name, value)
    raw.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' })
    let stopped = false
    let polling = false
    function stop() {
      if (stopped) return
      stopped = true
      clearInterval(tick)
      clearInterval(heartbeat)
      clearTimeout(lifetime)
      clients.delete(stop)
      if (!raw.destroyed) raw.end()
    }
    function send(frame: string) { if (!stopped && !raw.write(frame)) stop() }
    async function poll() {
      if (stopped || polling) return
      polling = true
      try {
        const result = await service.revisions(cursor)
        if (result.reset) send(aggregateEvent('reset', result.head))
        else for (const revision of result.revisions) send(aggregateEvent('aggregate', revision))
        cursor = result.head
      } catch { stop() }
      finally { polling = false }
    }
    const tick = setInterval(() => void poll(), 1250)
    const heartbeat = setInterval(() => send(': heartbeat\n\n'), 7000)
    const lifetime = setTimeout(stop, 120_000)
    clients.add(stop)
    raw.once('close', stop)
    send('retry: 3000\n\n')
    void poll()
  })
}
