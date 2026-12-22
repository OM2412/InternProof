import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createServer } from '../src/http/server.ts'
import { createSyncService } from '../src/application/sync-service.ts'
import { createCommunityService } from '../src/application/community-service.ts'
import { createOidcVerifier } from '../src/infrastructure/oidc.ts'
import { createReportClient } from '../../contracts/v1/report-client.ts'
import { aggregateEvent, streamCursor } from '../src/http/public-stream.ts'
import { submission } from '../../contracts/v1/report-validation.ts'
import { memoryRepository } from './memory-repository.mjs'
import { fixtureCommunity, inventedCampaign, reportInput } from './community-fixtures.mjs'

const issuer = 'https://issuer.example.invalid'
const audience = 'internproof-test'
const keys = await generateKeyPair('ES256')
const key = await exportJWK(keys.publicKey)
const verifier = createOidcVerifier({ issuer, audience, scope: 'sync', moderatorScope: 'moderate', tokenType: 'at+jwt', jwksUrl: `${issuer}/jwks` }, createLocalJWKSet({ keys: [key] }))
const token = (subject, scope) => new SignJWT({ scope }).setProtectedHeader({ alg: 'ES256', typ: 'at+jwt' })
  .setIssuer(issuer).setAudience(audience).setSubject(subject).setIssuedAt().setExpirationTime('5m').sign(keys.privateKey)
const [alice, bob, moderator] = await Promise.all([token('alice', 'sync'), token('bob', 'sync'), token('reviewer', 'sync moderate')])
const auth = (value) => ({ authorization: `Bearer ${value}` })
const make = (enabled = true, repo = fixtureCommunity()) => createServer(createSyncService(memoryRepository(), verifier), { community: createCommunityService(repo, enabled) })
const post = (app, url, who, payload) => app.inject({ method: 'POST', url, headers: auth(who), payload })
const put = (app, url, who, payload) => app.inject({ method: 'PUT', url, headers: auth(who), payload })
const decision = (state, version, publishCampaignId = null) => ({ state, version, publishCampaignId, evidenceReviewed: !!publishCampaignId, note: 'Checked the supplied material; attribution remains unverified.' })

test('intake fails closed without a migrated repository or the feature flag; scope and ownership are enforced', async (t) => {
  for (const app of [make(false), make(true, { ...fixtureCommunity(), ready: async () => { throw Error('not migrated') } })]) {
    t.after(() => app.close())
    assert.equal((await app.inject('/v1/reports/status')).json().enabled, false)
    assert.equal((await post(app, '/v1/reports', alice, reportInput())).statusCode, 503)
    assert.equal((await app.inject('/v1/intelligence')).statusCode, 503)
  }
  const app = make(); t.after(() => app.close())
  assert.equal((await app.inject('/v1/reports')).statusCode, 401)
  const report = (await post(app, '/v1/reports', alice, reportInput())).json()
  assert.equal((await app.inject({ url: `/v1/reports/${report.id}`, headers: auth(bob) })).statusCode, 404)
  assert.equal((await app.inject({ url: '/v1/moderation', headers: auth(alice) })).statusCode, 403)
  assert.equal((await app.inject({ url: `/v1/moderation/${report.id}`, headers: auth(moderator) })).json().report.evidence, report.evidence)
  const owned = (await post(app, '/v1/reports', moderator, reportInput())).json()
  assert.equal((await put(app, `/v1/moderation/${owned.id}`, moderator, decision('under_review', 1))).statusCode, 403)
})

test('report submission validation refuses credentials and private fields before transmission', async () => {
  for (const report of [{ evidence: 'Password: sample' }, { evidence: 'Cookie: sample' }, { evidence: '123456' }, { evidence: 'ओटीपी १२३४५६' },
    { description: 'Browser history: https://example.invalid' }, { opportunityUrl: 'https://example.invalid/offer?token=demo' },
    { opportunityUrl: 'https://example.invalid/private/path' }, { privateField: 'forbidden' }, { category: 'campaign_correction' }]) assert.equal(submission(reportInput(report)), null)
  const input = reportInput()
  assert.deepEqual(submission(input), input)
  assert.equal(submission({ ...input, consent: false }), null)
  let sent = 0
  const api = createReportClient('http://localhost:8787', 'x.y.z', async () => { sent++; throw Error('unexpected fetch') })
  assert.throws(() => api.submit(reportInput({ evidence: 'OTP: 123456' })), { status: 400 })
  assert.equal(sent, 0)
})

test('duplicate submission, correction and appeal, state guards and concurrent moderation', async (t) => {
  const app = make(); t.after(() => app.close())
  const draft = reportInput()
  const send = (input) => post(app, '/v1/reports', alice, input)
  const [first, retry] = await Promise.all([send(draft), send(draft)])
  assert.equal(first.statusCode, 201); assert.equal(first.json().id, retry.json().id)
  assert.equal((await send(reportInput({ description: 'The same listing requested a different amount.' }))).statusCode, 409)
  const id = first.json().id
  const path = `/v1/moderation/${id}`
  assert.equal((await put(app, path, moderator, decision('reviewed', 1, inventedCampaign.id))).statusCode, 409)
  assert.equal((await put(app, path, moderator, decision('under_review', 1))).statusCode, 200)
  const concurrent = await Promise.all([put(app, path, moderator, decision('reviewed', 2, inventedCampaign.id)), put(app, path, moderator, decision('reviewed', 2, inventedCampaign.id))])
  assert.deepEqual(concurrent.map((result) => result.statusCode).sort(), [200, 409])
  const requested = await post(app, `/v1/reports/${id}/challenges`, alice, { kind: 'appeal', description: 'The dates in this report need correction.' })
  assert.equal(requested.json().version, 4)
  assert.equal((await app.inject({ url: '/v1/moderation?state=challenged', headers: auth(moderator) })).json().items.length, 1)
  await put(app, path, moderator, decision('under_review', 4))
  const corrected = await put(app, path, moderator, decision('corrected', 5))
  assert.equal(corrected.json().state, 'corrected')
  const privateDetail = (await app.inject({ url: `/v1/reports/${id}`, headers: auth(alice) })).json()
  assert.equal(privateDetail.challengeOpen, false)
  assert.equal(privateDetail.history.length, 6)
  assert.equal((await app.inject('/v1/intelligence')).json().totals.reports, 0)
})

async function subscribe(url, controller, last) {
  const response = await fetch(url, { signal: controller.signal, headers: last === undefined ? {} : { 'Last-Event-ID': String(last) } })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^text\/event-stream/u)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  return async () => {
    while (true) {
      while (pending.includes('\n\n')) {
        const index = pending.indexOf('\n\n')
        const frame = pending.slice(0, index); pending = pending.slice(index + 2)
        if (frame.startsWith('id:')) return frame
      }
      const result = await reader.read()
      assert.equal(result.done, false)
      pending += decoder.decode(result.value, { stream: true })
    }
  }
}

test('one publication updates two independent SSE connections and a reconnect replays the missed revision', { timeout: 12_000 }, async (t) => {
  const app = make(); const controller = new AbortController()
  t.after(async () => { controller.abort(); await app.close() })
  const url = await app.listen({ host: '127.0.0.1', port: 0 })
  const stream = `${url}/v1/intelligence/events`
  const [first, second] = await Promise.all([subscribe(stream, controller), subscribe(stream, controller)])
  const reset = aggregateEvent('reset', 0).trim()
  assert.deepEqual(await Promise.all([first(), second()]), [reset, reset])
  const receipt = (await post(app, '/v1/reports', alice, reportInput())).json()
  assert.equal((await app.inject('/v1/intelligence')).json().totals.reports, 0)
  const path = `/v1/moderation/${receipt.id}`
  await put(app, path, moderator, decision('under_review', 1))
  await put(app, path, moderator, decision('reviewed', 2, inventedCampaign.id))
  const frame = aggregateEvent('aggregate', 1).trim()
  assert.deepEqual(await Promise.all([first(), second()]), [frame, frame])
  const resumed = await subscribe(stream, controller, 0)
  assert.equal(await resumed(), frame)
  const snapshot = (await app.inject('/v1/intelligence')).json()
  assert.deepEqual(snapshot.totals, { reports: 1, uniqueReporters: 1, evidenceReviewed: 1 })
  assert.doesNotMatch(JSON.stringify(snapshot), /joining fee|Invented recruiting desk|opportunityUrl|reporterId|\.invalid/u)
  assert.equal(streamCursor('1'), 1)
  assert.throws(() => streamCursor('1\nsecret'), { code: 'invalid' })
  const ahead = await subscribe(stream, controller, 200)
  assert.equal(await ahead(), aggregateEvent('reset', 1).trim())
})

test('different reporters can submit the same listing and report totals do not equal distinct accounts', async (t) => {
  const app = make(); t.after(() => app.close())
  const input = reportInput()
  const results = await Promise.all([post(app, '/v1/reports', alice, input), post(app, '/v1/reports', bob, input),
    post(app, '/v1/reports', alice, reportInput({ category: 'impersonation' }))])
  for (const result of results) {
    assert.equal(result.statusCode, 201)
    const route = `/v1/moderation/${result.json().id}`
    assert.equal((await put(app, route, moderator, decision('under_review', 1))).statusCode, 200)
    assert.equal((await put(app, route, moderator, decision('reviewed', 2, inventedCampaign.id))).statusCode, 200)
  }
  assert.deepEqual((await app.inject('/v1/intelligence')).json().totals, { reports: 3, uniqueReporters: 2, evidenceReviewed: 3 })
  assert.deepEqual((await app.inject('/v1/intelligence?from=2020-01-01&to=2020-06-01')).json().totals, { reports: 0, uniqueReporters: 0, evidenceReviewed: 0 })
  assert.equal((await app.inject('/v1/intelligence?from=2020-01-01&to=2023-01-01')).statusCode, 400)
})
