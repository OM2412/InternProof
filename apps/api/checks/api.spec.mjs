import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createServer } from '../src/http/server.ts'
import { createSyncService } from '../src/application/sync-service.ts'
import { createOidcVerifier } from '../src/infrastructure/oidc.ts'
import { readConfig } from '../src/infrastructure/config.ts'
import { createPgRepository } from '../src/infrastructure/pg-repository.ts'
import { createApiClient, SyncError } from '../../contracts/v1/client.ts'
import { createSyncSession } from '../../contracts/v1/sync.ts'
import { applicationCopy, parseMutation, scanCopy } from '../../contracts/v1/validation.ts'
import { memoryRepository } from './memory-repository.mjs'

const issuer = 'https://identity.synthetic.invalid'
const audience = 'internproof-test-api'
const scope = 'internproof:sync'
const tokenType = 'at+jwt'
const allowedOrigin = 'http://localhost:5173'
const oidc = { issuer, audience, scope, tokenType, jwksUrl: `${issuer}/jwks` }
const keys = await generateKeyPair('ES256')
const jwk = await exportJWK(keys.publicKey)
const verifier = createOidcVerifier(oidc, createLocalJWKSet({ keys: [{ ...jwk, kid: 'fixture-key' }] }))
const record = { company: 'Synthetic Labs', position: 'Research Intern', status: 'saved', deadline: '2030-03-01', archived: false }
const evidence = '🌙 भर्ती ₹५०० रजिस्ट्रेशन फीस'
const scan = { kind: 'payment demand', evidence: { text: evidence, start: 0, end: evidence.length } }

const token = (subject, options = {}) => new SignJWT({ scope: options.scope ?? scope })
  .setProtectedHeader({ alg: 'ES256', kid: 'fixture-key', typ: options.type ?? tokenType })
  .setIssuer(options.issuer ?? issuer).setAudience(options.audience ?? audience).setSubject(subject)
  .setIssuedAt().setExpirationTime(options.expiry ?? '10m').sign(keys.privateKey)
const auth = (token) => ({ authorization: `Bearer ${token}`, origin: allowedOrigin })
const setup = (repo = memoryRepository(), options = {}) => createServer(createSyncService(repo, verifier), { origins: new Set([allowedOrigin]), ...options })

test('OIDC enforces expiry, issuer, audience, access-token type and scope; disabled auth fails closed', async (t) => {
  const server = setup()
  t.after(() => server.close())
  for (const [options, status] of [[{}, 200], [{ expiry: '-1m' }, 401], [{ issuer: 'https://untrusted.invalid' }, 401],
    [{ audience: 'another-api' }, 401], [{ type: 'JWT' }, 401], [{ scope: 'anything-else' }, 403]]) {
    const response = await server.inject({ url: '/v1/me', headers: auth(await token('alice', options)) })
    assert.equal(response.statusCode, status)
  }
  assert.equal((await server.inject({ url: '/v1/me' })).statusCode, 401)
  await assert.rejects(createOidcVerifier(null).verify(await token('alice')), { code: 'unavailable' })
})

test('authorized application lifecycle, replay and conflict are owner-scoped', async (t) => {
  const server = setup()
  t.after(() => server.close())
  const alice = auth(await token('alice'))
  const bob = auth(await token('bob'))
  const url = `/v1/applications/${randomUUID()}`
  const first = { mutationId: randomUUID(), expectedVersion: 0, data: record }
  const put = (headers, payload) => server.inject({ method: 'PUT', url, headers, payload })
  const created = (await put(alice, first)).json()
  assert.equal(created.version, 1)
  assert.deepEqual((await put(alice, first)).json(), created)
  assert.equal((await server.inject({ url, headers: bob })).statusCode, 404)
  assert.deepEqual((await server.inject({ url: '/v1/applications', headers: bob })).json(), { items: [], next: null })
  const other = await put(bob, { ...first, expectedVersion: 1 })
  assert.equal(other.statusCode, 409)
  assert.equal(other.json().error.current, undefined)
  const alteredIdempotent = await put(alice, { ...first, data: { ...record, position: 'Different role' } })
  assert.equal(alteredIdempotent.statusCode, 409)
  const updated = await put(alice, { mutationId: randomUUID(), expectedVersion: 1, data: { ...record, status: 'interview', archived: true } })
  assert.equal(updated.json().version, 2)
  assert.equal((await server.inject({ url, headers: alice })).json().data.archived, true)
  assert.equal((await put(alice, { mutationId: randomUUID(), expectedVersion: 1, data: record })).json().error.current.version, 2)
  assert.equal((await put(alice, { mutationId: randomUUID(), expectedVersion: 2, data: null })).json().deleted, true)
  assert.equal((await server.inject({ url, headers: alice })).statusCode, 404)
  assert.equal((await server.inject({ method: 'POST', url: '/v1/reports', headers: alice, payload: {} })).statusCode, 404)
})

test('strict validation refuses additional fields and known secrets, preserving exact UTF-16 offsets', () => {
  assert.deepEqual(applicationCopy(record), record)
  for (const data of [{ ...record, notes: 'local only' }, { ...record, sourceUrl: 'https://example.invalid/path' },
    { ...record, deadline: '2030-02-30' }, { ...record, status: 'unknown' }, { ...record, position: 'Password: example' },
    { ...record, company: '012345' }, { ...record, company: 'Cookie: example' }, { ...record, company: 'OTP: 123456' }]) {
    assert.equal(applicationCopy(data), null)
  }
  assert.deepEqual(scanCopy(scan), scan)
  assert.equal(scanCopy({ ...scan, evidence: { ...scan.evidence, end: [...evidence].length } }), null)
  assert.equal(scanCopy({ ...scan, fullText: 'raw content' }), null)
  assert.equal(parseMutation('scans', { mutationId: randomUUID(), expectedVersion: 0, data: null }), null)
})

test('restrictive CORS, body limits, safe logs, health, readiness, and rate limits', async (t) => {
  const logs = []
  const server = setup({ ...memoryRepository(), ready: async () => false }, { log: (entry) => logs.push(entry), requestsPerMinute: 16, now: () => 0 })
  t.after(() => server.close())
  assert.equal((await server.inject({ url: '/health' })).statusCode, 200)
  assert.equal((await server.inject({ url: '/ready' })).statusCode, 503)
  assert.equal((await server.inject({ url: '/health', headers: { origin: 'https://untrusted.invalid' } })).statusCode, 403)
  const headers = auth(await token('log-fixture'))
  const preflight = await server.inject({ method: 'OPTIONS', url: '/v1/applications/abc', headers: { origin: allowedOrigin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization, content-type' } })
  assert.equal(preflight.statusCode, 204)
  assert.equal(preflight.headers['access-control-allow-origin'], allowedOrigin)
  assert.equal(preflight.headers['access-control-allow-credentials'], undefined)
  assert.equal((await server.inject({ method: 'PUT', url: '/v1/applications/'+randomUUID(), headers: { ...headers, 'content-type': 'text/plain' }, payload: 'secret test text' })).statusCode, 415)
  assert.equal((await server.inject({ method: 'PUT', url: '/v1/applications/'+randomUUID(), headers, payload: { data: 'x'.repeat(15_000) } })).statusCode, 413)
  assert.equal((await server.inject({ url: '/nonexistent-secret-path?secret=query' })).statusCode, 404)
  assert.doesNotMatch(JSON.stringify(logs), /log-fixture|nonexistent-secret-path|secret test text|Bearer/u)
  for (let request = 0; request < 9; request++) assert.equal((await server.inject({ url: '/health' })).statusCode, 200)
  assert.equal((await server.inject({ url: '/health' })).statusCode, 429)
})

test('consented sync retries a lost response with the same identifiers without uploading cookies or local fields', async (t) => {
  const server = setup()
  t.after(() => server.close())
  const requests = []
  let lose = true
  const transport = async (url, options) => {
    requests.push({ url, options })
    const endpoint = new URL(url)
    const result = await server.inject({ url: endpoint.pathname + endpoint.search, method: options.method, headers: options.headers, payload: options.body })
    if (lose && options.method === 'PUT') { lose = false; throw new Error('Synthetic response loss') }
    return new Response(result.body, { status: result.statusCode })
  }
  const client = createApiClient('http://localhost:8787', await token('sync-fixture'), transport)
  const account = await client.account()
  const links = new Map()
  const state = { async link(key, update) { const next = update ? update(links.get(key)) : links.get(key); if (update) links.set(key, next); return next } }
  const sync = createSyncSession(client, account, state)
  await assert.rejects(sync.push('scans', 'local-finding', scan), { code: 'offline' })
  await assert.rejects(sync.push('scans', 'local-finding', { kind: 'insufficient evidence', evidence: null }), { code: 'conflict' })
  const receipt = await createSyncSession(client, account, state).push('scans', 'local-finding', scan)
  assert.equal(receipt.version, 1)
  assert.deepEqual(await sync.push('scans', 'local-finding', scan), receipt)
  const uploads = requests.filter(({ options }) => options.method === 'PUT')
  assert.equal(uploads.length, 2)
  assert.equal(uploads[0].url, uploads[1].url)
  assert.equal(uploads[0].options.body, uploads[1].options.body)
  assert.equal(uploads[0].options.credentials, 'omit')
  assert.equal(uploads[0].options.redirect, 'error')
  assert.deepEqual(JSON.parse(uploads[0].options.body).data, scan)
  assert.ok(!JSON.stringify([...links.values()]).includes(evidence))
  const networkRequests = requests.length
  await assert.rejects(client.put('applications', randomUUID(), { mutationId: randomUUID(), expectedVersion: 0, data: { ...record, notes: 'Never send this' } }), { code: 'invalid' })
  assert.equal(requests.length, networkRequests)
  assert.equal((await sync.list('scans')).items.length, 1)
  const expired = createApiClient('http://localhost:8787', await token('sync-fixture', { expiry: '-1m' }), transport)
  await assert.rejects(expired.account(), { code: 'expired' })
  assert.throws(() => createApiClient('http://untrusted.invalid', 'x.y.z', transport), SyncError)
})

test('Phase 08 creates no server intake or retrieval route for complaints, evidence packages or acknowledgements', async (t) => {
  const logs = []
  const server = setup(memoryRepository(), { log: (entry) => logs.push(entry) })
  t.after(() => server.close())
  const headers = auth(await token('complaint-fixture'))
  for (const path of ['/v1/complaints','/v1/complaints/evidence','/v1/complaints/acknowledgements']) {
    const result = await server.inject({ method:'POST',url:path,headers,payload:{ text:'private-complaint-fixture' } })
    assert.equal(result.statusCode,404)
    assert.equal(result.headers['cache-control'],'no-store')
    assert.doesNotMatch(result.body,/private-complaint-fixture|complaint-fixture/u)
    assert.equal((await server.inject({ method:'GET',url:path,headers })).statusCode,404)
  }
  assert.doesNotMatch(JSON.stringify(logs),/private-complaint-fixture|complaint-fixture|Bearer/u)
})

test('database failure responses contain no connection details and configuration rejects broad browser access', async (t) => {
  const repo = memoryRepository()
  repo.get = async () => { throw Object.assign(new Error('private database evidence'), { code: 'ECONNREFUSED' }) }
  const server = setup(repo)
  t.after(() => server.close())
  const answer = await server.inject({ url: `/v1/scans/${randomUUID()}`, headers: auth(await token('fixture')) })
  assert.equal(answer.statusCode, 503)
  assert.doesNotMatch(answer.body, /private database evidence/u)
  assert.throws(() => readConfig({ DATABASE_URL: 'postgres://localhost/test', CORS_ORIGINS: '*' }))
  assert.throws(() => readConfig({ DATABASE_URL: 'postgres://localhost/test', OIDC_ISSUER: issuer }))
  assert.equal(readConfig({ DATABASE_URL: 'postgres://localhost/test', CORS_ORIGINS: allowedOrigin }).origins.has(allowedOrigin), true)
})

test('PostgreSQL repository rolls back and releases a failed write without recording or acknowledging it', async () => {
  const statements = []
  const failure = new Error('Synthetic write failure')
  const id = randomUUID()
  const repo = createPgRepository({ connect: async () => ({
    async query(sql) {
      statements.push(sql)
      if (sql.startsWith('INSERT INTO sync_records')) return { rows: [{ id, version: 1, deleted: false, updated_at: new Date() }] }
      if (sql.startsWith('INSERT INTO applications')) throw failure
      return { rows: [] }
    },
    release: () => statements.push('release'),
  }) })
  await assert.rejects(repo.mutate(randomUUID(), 'applications', id, { mutationId: randomUUID(), expectedVersion: 0, data: record }), failure)
  assert.equal(statements[0], 'BEGIN')
  assert.deepEqual(statements.slice(-2), ['ROLLBACK', 'release'])
  assert.ok(!statements.some((sql) => /INSERT INTO (sync_mutations|audit_events)/u.test(sql) || sql === 'COMMIT'))
})
