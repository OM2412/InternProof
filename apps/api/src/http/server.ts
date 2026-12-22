import { randomUUID } from 'node:crypto'
import Fastify from 'fastify'
import { apiVersion } from '../../../contracts/v1/contracts.ts'
import type { Resource } from '../../../contracts/v1/contracts.ts'
import { ApiError } from '../application/errors.ts'
import { createSyncService } from '../application/sync-service.ts'
import type { createCommunityService } from '../application/community-service.ts'
import { communityRoutes } from './community-routes.ts'
import type { createResearchService } from '../application/research-service.ts'
import { researchRoutes } from './research-routes.ts'

type Service = ReturnType<typeof createSyncService>
type LogEntry = { event: string; requestId: string; method: string; route: string; status: number; durationMs: number }

function normalizeError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (!error || typeof error !== 'object') return new ApiError('internal')
  const { code, statusCode } = error as { code?: string; statusCode?: number }
  if (code === 'FST_ERR_CTP_BODY_TOO_LARGE') return new ApiError('too_large')
  if (code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') return new ApiError('unsupported_media')
  if (typeof code === 'string' && /^(?:08\d{3}|57P0[13]|57014|55P03|ECONNREFUSED|ECONNRESET|ETIMEDOUT)$/u.test(code)) return new ApiError('unavailable')
  if (statusCode === 400) return new ApiError('invalid')
  return new ApiError('internal')
}

export function createServer(service: Service, { origins = new Set<string>(), log = () => {}, requestsPerMinute = 120, now = Date.now, community, research }: {
  origins?: ReadonlySet<string>; log?: (entry: LogEntry) => void; requestsPerMinute?: number; now?: () => number; community?: ReturnType<typeof createCommunityService>; research?: ReturnType<typeof createResearchService>;
} = {}) {
  const app = Fastify({ logger: false, bodyLimit: 12 * 1024, genReqId: () => randomUUID(), requestIdHeader: false,
    trustProxy: false, requestTimeout: 10_000, connectionTimeout: 15_000, routerOptions: { maxParamLength: 128 } })
  const counters = new Map<string, number>()
  let bucket = -1
  app.addHook('onRequest', async (request, reply) => {
    reply.headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Vary': 'Origin', 'X-Request-Id': request.id })
    const current = Math.floor(now() / 60_000)
    if (current !== bucket) { counters.clear(); bucket = current }
    const count = counters.get(request.ip) ?? 0
    if (count >= requestsPerMinute || (!counters.has(request.ip) && counters.size >= 4096)) {
      reply.header('Retry-After', '60')
      throw new ApiError('rate_limited')
    }
    counters.set(request.ip, count + 1)
    const origin = request.headers.origin
    if (origin) {
      if (!origins.has(origin)) throw new ApiError('forbidden')
      reply.header('Access-Control-Allow-Origin', origin)
    }
    if (request.method === 'OPTIONS') {
      if (!origin || !['GET', 'PUT', 'POST'].includes(request.headers['access-control-request-method'] ?? '')) throw new ApiError('forbidden')
      const requested = request.headers['access-control-request-headers']?.split(',').map((item) => item.trim().toLowerCase()) ?? []
      if (requested.some((name) => !['authorization', 'content-type', 'last-event-id'].includes(name))) throw new ApiError('forbidden')
      return reply.headers({ 'Access-Control-Allow-Methods': 'GET, PUT, POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Last-Event-ID' }).code(204).send()
    }
    if (['PUT', 'POST'].includes(request.method) && !/^application\/json(?:\s*;|$)/iu.test(request.headers['content-type'] ?? '')) throw new ApiError('unsupported_media')
  })
  app.options('/*', (_request, reply) => reply.code(204).send())
  app.setErrorHandler((error, request, reply) => {
    const failure = normalizeError(error)
    if (failure.status === 401) reply.header('WWW-Authenticate', 'Bearer')
    if (failure.status === 429 && !reply.hasHeader('Retry-After')) reply.header('Retry-After', 60)
    return reply.code(failure.status).send({ error: { code: failure.code, message: failure.message, requestId: request.id, ...(failure.current && { current: failure.current }) } })
  })
  app.setNotFoundHandler(() => { throw new ApiError('not_found') })
  app.addHook('onResponse', async (request, reply) => {
    log({ event: 'http_request', requestId: request.id, method: request.method, route: request.routeOptions.url ?? 'unmatched', status: reply.statusCode, durationMs: Math.round(reply.elapsedTime) })
  })
  app.get('/health', async () => ({ status: 'ok' }))
  app.get('/ready', async () => { if (!await service.ready().catch(() => false)) throw new ApiError('unavailable'); return { status: 'ready' } })
  app.get(`${apiVersion}/me`, async (request) => service.account(request.headers.authorization))
  for (const resource of ['applications', 'scans'] satisfies Resource[]) {
    app.get<{ Querystring: { after?: string } }>(`${apiVersion}/${resource}`, async (request) => {
      const owner = await service.account(request.headers.authorization)
      return service.list(owner.id, resource, request.query.after)
    })
    app.get<{ Params: { id: string } }>(`${apiVersion}/${resource}/:id`, async (request) => {
      const owner = await service.account(request.headers.authorization)
      return service.get(owner.id, resource, request.params.id)
    })
    app.put<{ Params: { id: string } }>(`${apiVersion}/${resource}/:id`, async (request) => {
      const owner = await service.account(request.headers.authorization)
      return service.put(owner.id, resource, request.params.id, request.body)
    })
  }
  if (community) communityRoutes(app, service.principal, community)
  if (research) researchRoutes(app, service.principal, research)
  return app
}
