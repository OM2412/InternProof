import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { createResearchService } from '../application/research-service.ts'
import type { createSyncService } from '../application/sync-service.ts'

type Service = ReturnType<typeof createResearchService>
type Principal = ReturnType<typeof createSyncService>['principal']
type Target = { type: string; id: string }

export function researchRoutes(app: FastifyInstance, principal: Principal, research: Service) {
  const base = '/v1/research'
  async function account(request: FastifyRequest, moderator = false) {
    await research.requireReady(true)
    return (await principal(request.headers.authorization, moderator)).id
  }
  app.get<{ Querystring: { q?: string } }>(base, async (request) => {
    await research.requireReady(); return research.directory(request.query.q)
  })
  app.get<{ Params: Target }>(`${base}/profiles/:type/:id`, async (request) => {
    await research.requireReady(); return research.detail(request.params.type, request.params.id)
  })
  app.get<{ Querystring: { after?: string } }>(`${base}/feedback`, async (request) => research.feedback(await account(request), request.query.after))
  app.post(`${base}/feedback`, async (request, reply) => reply.code(201).send(await research.submitFeedback(await account(request),request.body)))
  app.get<{ Querystring: { after?: string } }>(`${base}/moderation/feedback`, async (request) => {
    await account(request,true); return research.feedback(null,request.query.after)
  })
  app.put<{ Params: { id: string } }>(`${base}/moderation/feedback/:id`, async (request) => research.reviewFeedback(await account(request,true),request.params.id,request.body))
  app.get<{ Params: Target }>(`${base}/moderation/sources/:type/:id`, async (request) => {
    await account(request,true); return research.sources(request.params.type,request.params.id)
  })
  app.get<{ Params: Target }>(`${base}/moderation/history/:type/:id`, async (request) => {
    await account(request,true); return research.audit(request.params.type,request.params.id)
  })
  app.put<{ Params: { id: string } }>(`${base}/moderation/companies/:id`, async (request, reply) => {
    await research.saveCompany(await account(request,true),request.params.id,request.body); return reply.code(204).send()
  })
  app.put<{ Params: { id: string } }>(`${base}/moderation/campaigns/:id`, async (request, reply) => {
    await research.saveCampaign(await account(request,true),request.params.id,request.body); return reply.code(204).send()
  })
  app.put<{ Params: { id: string } }>(`${base}/moderation/sources/:id`, async (request, reply) => {
    await research.saveSource(await account(request,true),request.params.id,request.body); return reply.code(204).send()
  })
}
