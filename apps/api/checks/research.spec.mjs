import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { canonicalDomain, profileDraft, referenceUrl, sourceDraft } from '../../contracts/v1/research-validation.ts'
import { createReportClient } from '../../contracts/v1/report-client.ts'
import { domainConflicts, projectSource } from '../src/domain/research.ts'
import { manualSourceProvider } from '../src/infrastructure/manual-source-provider.ts'
import { createResearchService } from '../src/application/research-service.ts'
import { ApiError } from '../src/application/errors.ts'
import { createServer } from '../src/http/server.ts'
import { createSyncService } from '../src/application/sync-service.ts'
import { memoryRepository } from './memory-repository.mjs'

const company = { type: 'company', id: randomUUID() }
const campaign = { type: 'campaign', id: randomUUID() }
const observedAt = '2024-05-01T12:00:00.000Z'
const author = 'Bearer sample.fixture.author'
const moderator = 'Bearer sample.fixture.moderator'
const observer = 'Bearer sample.fixture.observer'
const companyInput = { version: 0, name: 'Invented Arbor Labs', domain: 'arbor.example.invalid', careersUrl: 'https://careers.arbor.example.invalid/roles', aliases: ['Arbor Research'] }
const source = { version: 0, subject: company, category: 'registry', url: 'https://registry.example.invalid/companies/arbor', observedAt,
  status: 'reviewed', claim: 'official_domain', domain: 'arbor.example.invalid', reportId: null, reviewNote: 'Synthetic private note.' }
const withProvenance = (input) => ({ ...input, id: randomUUID(), provenance: input.category === 'community' ? 'moderated_community' : 'manual_url_review', reviewedAt: observedAt })

function fixture() {
  const feedback = []
  const sources = []
  return {
    ready: async () => true,
    detail: async () => ({ campaigns: [], sources: sources.filter((item) => item.status !== 'pending' && item.status !== 'withdrawn').map(projectSource), conflicts: [] }),
    saveSource: async (_actor,id,input) => { sources.push({ ...input,id }) },
    submitFeedback: async (owner,input) => {
      const record = { ...input,id:randomUUID(),version:1,status:'pending',note:null,createdAt:observedAt }
      feedback.push({ owner,record }); return record
    },
    feedback: async (owner) => ({ items: feedback.filter((row) => !owner || row.owner === owner).map(({ record }) => record),next:null }),
    reviewFeedback: async (actor,id,input) => {
      const row = feedback.find(({ record }) => record.id === id)
      if (row.owner === actor) throw new ApiError('forbidden')
      if (row.record.version !== input.version || row.record.status !== 'pending') throw new ApiError('conflict')
      row.record = { ...row.record, version:input.version+1,status:input.status,note:input.note }; return row.record
    },
  }
}
const context = (write = true, provider = manualSourceProvider()) => {
  const identity = { verify: async (token) => ({ issuer:'https://identity.example.invalid', subject:token, moderator:token.endsWith('.moderator') }) }
  const research = createResearchService(fixture(),provider,async () => write)
  return createServer(createSyncService(memoryRepository(),identity),{ research })
}
const base = '/v1/research'
const request = (app,method,url,authorization,payload) => app.inject({ method,url,headers:authorization ? { authorization } : {},payload })

test('canonical domains reject collisions and duplicate aliases; careers URLs stay under the listed domain', () => {
  assert.equal(canonicalDomain(' WWW.Arbor.Example.INVALID. '), companyInput.domain)
  assert.equal(canonicalDomain('bücher.example.invalid'), canonicalDomain('xn--bcher-kva.example.invalid'))
  assert.equal(canonicalDomain('arbor.example.invalid:443'), null)
  assert.equal(profileDraft({ ...companyInput, aliases:['Ａrbor Research','arbor  research'] }),null)
  assert.equal(profileDraft({ ...companyInput,careersUrl:'https://arbor.example.invalid.other.invalid/roles' }),null)
  assert.deepEqual(profileDraft(companyInput), companyInput)
})

test('manual references deny unsafe or sensitive URL components and mark inaccessible sources unavailable', async () => {
  const blocked = ['http://registry.example.invalid/arbor','https://127.0.0.1/registry','https://[::1]/registry','https://local.internal/registry',
    'https://user:pass@registry.example.invalid/companies','https://registry.example.invalid/companies?session=value','https://registry.example.invalid/companies#note',
    'https://registry.example.invalid/private/record','https://registry.example.invalid/%70rivate/record','https://registry.example.invalid/%']
  for (const value of blocked) assert.equal(referenceUrl(value),null)
  assert.equal(referenceUrl(source.url), source.url)
  const inaccessible = { ...source,status:'inaccessible',claim:'reference',domain:null }
  const provider = manualSourceProvider(() => new Date(observedAt))
  const metadata = await provider.capture(inaccessible)
  assert.deepEqual(metadata,{ provenance:'manual_url_review',reviewedAt:observedAt })
  const publicRecord = projectSource({ ...withProvenance(inaccessible), ...metadata })
  assert.equal(publicRecord.interpretation,'unavailable'); assert.equal(publicRecord.url,null)
  assert.equal(Object.hasOwn(publicRecord,'reviewNote'),false)
})

test('reviewed facts and allegations remain separate; a mismatch needs reviewed sources', () => {
  const registry = projectSource(withProvenance(source))
  const advisory = projectSource(withProvenance({ ...source,subject:campaign,category:'advisory',claim:'observed_recruiter_domain',domain:'arbor-careers.example.invalid' }))
  const linked = projectSource(withProvenance({ ...source,subject:campaign,category:'community',claim:'reference',url:null,domain:null,reportId:randomUUID() }))
  assert.equal(registry.interpretation,'reviewed_source'); assert.equal(linked.interpretation,'allegation'); assert.equal(linked.observedAt,'2024-05-01')
  for (const key of ['reportId','reviewNote','subject']) assert.equal(Object.hasOwn(linked,key),false)
  assert.deepEqual(domainConflicts([registry],[linked]),[])
  assert.deepEqual(domainConflicts([registry],[advisory]),[{ kind:'recruiter_domain_differs',domains:[registry.domain,advisory.domain],sourceIds:[registry.id,advisory.id] }])
  assert.equal(domainConflicts([registry,{ ...registry,id:randomUUID(),domain:'other.example.invalid' }],[advisory])[0].kind,'official_sources_disagree')
  assert.equal(sourceDraft({ ...source,status:'inaccessible' }),null)
  assert.equal(sourceDraft({ ...source,subject:campaign,category:'community',reportId:randomUUID() }),null)
})

test('source mutations and versions are moderator-only; public projections lack private content', async (t) => {
  let captures = 0
  const app = context(true,{ async capture(input) { captures++; return manualSourceProvider().capture(input) } }); t.after(() => app.close())
  const id = randomUUID()
  const endpoint = `${base}/moderation/sources/${id}`
  assert.equal((await request(app,'PUT',endpoint,undefined,source)).statusCode,401)
  assert.equal((await request(app,'PUT',endpoint,author,source)).statusCode,403)
  assert.equal((await request(app,'PUT',endpoint,moderator,{ ...source,observedAt:'2099-05-01T12:00:00.000Z' })).statusCode,400)
  assert.equal(captures,0)
  assert.equal((await request(app,'PUT',endpoint,moderator,source)).statusCode,204)
  const result = await app.inject(`${base}/profiles/company/${company.id}`)
  assert.equal(result.statusCode,200)
  assert.equal(result.json().sources[0].claim,'official_domain')
  assert.doesNotMatch(result.body,/Synthetic private note|reviewNote|reportId/u)
  assert.equal((await request(app,'GET',`${base}/moderation/history/source/${id}`,author)).statusCode,403)
})

test('correction flow requires consent, scopes history to the author, and refuses stale or self review', async (t) => {
  const app = context(); const disabled = context(false); t.after(async () => { await app.close(); await disabled.close() })
  const data = { subject:company, kind:'correction',body:'Please correct the registered name.',operationId:randomUUID(),consent:true }
  assert.equal((await request(disabled,'POST',`${base}/feedback`,author,data)).statusCode,503)
  assert.equal((await request(app,'POST',`${base}/feedback`,author,{ ...data,consent:false })).statusCode,400)
  const posted = await request(app,'POST',`${base}/feedback`,author,data)
  assert.equal(posted.statusCode,201)
  const { id } = posted.json()
  assert.equal((await request(app,'GET',`${base}/feedback`,observer)).json().items.length,0)
  assert.equal((await request(app,'GET',`${base}/feedback`,author)).json().items[0].status,'pending')
  const command = { version:1,status:'accepted',note:'Correct the listing after review.' }
  assert.equal((await request(app,'PUT',`${base}/moderation/feedback/${id}`,moderator,command)).json().version,2)
  assert.equal((await request(app,'PUT',`${base}/moderation/feedback/${id}`,moderator,command)).statusCode,409)
  const own = (await request(app,'POST',`${base}/feedback`,moderator,{ ...data,operationId:randomUUID(),kind:'company_response' })).json()
  assert.equal((await request(app,'PUT',`${base}/moderation/feedback/${own.id}`,moderator,command)).statusCode,403)
})

test('typed research client rejects private data before transmission and handles empty write receipts', async () => {
  let calls = 0
  const client = createReportClient('http://localhost:8787','x.y.z', async (_url,options) => {
    calls++; assert.equal(options.credentials,'omit'); assert.equal(options.redirect,'error')
    return new Response(null,{ status:204 })
  }).research
  assert.throws(() => client.submitFeedback({ subject:company, kind:'company_response',body:'My password: fake example',operationId:randomUUID(),consent:true }), { status:400 })
  assert.equal(calls,0)
  assert.equal(await client.saveCompany(company.id,companyInput),undefined)
  assert.equal(calls,1)
})
