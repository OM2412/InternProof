import type { FastifyInstance, FastifyRequest } from 'fastify'
import { apiVersion } from '../../../contracts/v1/contracts.ts'
import type { createCommunityService } from '../application/community-service.ts'
import type { createSyncService } from '../application/sync-service.ts'
import { registerAggregateStream } from './public-stream.ts'

type Service = ReturnType<typeof createCommunityService>
type Principal = ReturnType<typeof createSyncService>['principal']

export function communityRoutes(app: FastifyInstance, principal: Principal, service: Service) {
  async function account(request: FastifyRequest, moderator = false) {
    await service.requireAvailable()
    return (await principal(request.headers.authorization, moderator)).id
  }
  app.get(`${apiVersion}/reports/status`, async () => ({ enabled: await service.available() }))
  app.post(`${apiVersion}/reports`, async (request, reply) => {
    const owner = await account(request)
    return reply.code(201).send(await service.submit(owner, request.body))
  })
  app.get<{ Querystring: { after?: string } }>(`${apiVersion}/reports`, async (request) =>
    service.list(await account(request), request.query.after))
  app.get<{ Params: { id: string } }>(`${apiVersion}/reports/:id`, async (request) =>
    service.detail(await account(request), request.params.id))
  app.post<{ Params: { id: string } }>(`${apiVersion}/reports/:id/challenges`, async (request) =>
    service.challenge(await account(request), request.params.id, request.body))
  app.get<{ Querystring: { after?: string; state?: string } }>(`${apiVersion}/moderation`, async (request) => {
    await account(request, true)
    return service.queue(request.query.after, request.query.state)
  })
  app.get<{ Params: { id: string } }>(`${apiVersion}/moderation/:id`, async (request) => {
    await account(request, true)
    return service.detail(null, request.params.id)
  })
  app.put<{ Params: { id: string } }>(`${apiVersion}/moderation/:id`, async (request) =>
    service.moderate(await account(request, true), request.params.id, request.body))
  app.get(`${apiVersion}/intelligence/campaigns`, async () => { await service.requireAvailable(); return service.catalog() })
  app.get<{ Querystring: { from?: string; to?: string } }>(`${apiVersion}/intelligence`, async (request) => {
    await service.requireAvailable()
    return service.snapshot(request.query.from, request.query.to)
  })
  registerAggregateStream(app, service)
}
