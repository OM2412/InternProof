import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import pg from 'pg'
import { migrate } from '../src/infrastructure/migrations.ts'
import { createPgRepository } from '../src/infrastructure/pg-repository.ts'
import { createCommunityRepository } from '../src/infrastructure/pg-community.ts'
import { createResearchRepository } from '../src/infrastructure/pg-research.ts'
import { createResearchService } from '../src/application/research-service.ts'
import { manualSourceProvider } from '../src/infrastructure/manual-source-provider.ts'
import { reportInput } from './community-fixtures.mjs'

const database = process.env.TEST_DATABASE_URL
const issuer = 'https://fixture.example.invalid'
const time = '2024-05-01T12:00:00.000Z'
const companyInput = { name:'Invented Willow Cooperative', domain:'willow.example.invalid', careersUrl:'https://willow.example.invalid/careers', aliases:['Willow Studio'],version:0 }

test('real PostgreSQL research identity, audit, feedback, and corrected/rejected community projections', { skip: !database && 'Set TEST_DATABASE_URL to a disposable PostgreSQL 16+ database.', timeout: 25_000 }, async () => {
  const schema = `test_${randomUUID().replaceAll('-','')}`
  const admin = new pg.Pool({ connectionString:database,connectionTimeoutMillis:3000 })
  const pool = new pg.Pool({ connectionString:database,options:`-c search_path=${schema}`,connectionTimeoutMillis:3000 })
  try {
    await admin.query(`CREATE SCHEMA ${schema}`)
    await migrate(pool)
    const privateAccounts = createPgRepository(pool)
    const accounts = async (subject) => (await privateAccounts.account({ issuer,subject })).id
    const [author, reviewer, other] = await Promise.all(['author','moderator','other'].map(accounts))
    const research = createResearchRepository(pool)
    const community = createCommunityRepository(pool)
    const service = createResearchService(research,manualSourceProvider(),async () => true)
    const company = { type:'company',id:randomUUID() }
    const campaign = { type:'campaign',id:randomUUID() }
    assert.equal(await research.ready(),true)
    await service.saveCompany(reviewer,company.id,companyInput)
    await assert.rejects(service.saveCompany(reviewer,randomUUID(),{ ...companyInput,name:'Invented Birch Company',domain:'WWW.WILLOW.EXAMPLE.INVALID.',careersUrl:null }),{ code:'conflict' })
    await assert.rejects(service.saveCompany(reviewer,randomUUID(),{ ...companyInput,name:'Ｉnvented Willow Cooperative',domain:'other.example.invalid',careersUrl:null }),{ code:'conflict' })
    await service.saveCampaign(reviewer,campaign.id,{ version:0,label:'Synthetic recruitment alias',attribution:'possible_impersonation',aliases:['Synthetic Hiring Desk'],companyId:company.id })
    assert.equal((await service.directory('Willow Studio')).companies[0].id,company.id)
    assert.equal((await service.directory('Synthetic Hiring Desk')).campaigns[0].id,campaign.id)
    const registry = { version:0,subject:company,category:'registry',url:'https://registry.example.invalid/willow',observedAt:time,status:'reviewed',claim:'official_domain',domain:companyInput.domain,reportId:null,reviewNote:'Private review material' }
    const sourceId = randomUUID()
    await service.saveSource(reviewer,sourceId,registry)
    await service.saveSource(reviewer,randomUUID(),{ ...registry,subject:campaign,category:'advisory',claim:'observed_recruiter_domain',domain:'recruiter.example.invalid' })
    assert.equal((await service.detail('company',company.id)).company.verification,'source_supported')
    assert.equal((await service.detail('campaign',campaign.id)).conflicts[0].kind,'recruiter_domain_differs')
    await service.saveSource(reviewer,sourceId,{ ...registry,version:1,status:'inaccessible',claim:'reference',domain:null })
    const companyView = await service.detail('company',company.id)
    assert.equal(companyView.company.verification,'unverified')
    assert.equal(companyView.sources[0].url,null)
    assert.deepEqual((await research.audit('source',sourceId)).map(({ version }) => version),[2,1])
    assert.deepEqual((await service.detail('campaign',campaign.id)).conflicts,[])
    const feedback = { subject:company,kind:'company_response',body:'The registered company name has changed.',consent:true,operationId:randomUUID() }
    const sent = await service.submitFeedback(author,feedback)
    assert.equal((await service.submitFeedback(author,feedback)).id,sent.id)
    assert.deepEqual((await service.feedback(other,undefined)).items,[])
    await assert.rejects(service.reviewFeedback(author,sent.id,{ version:1,status:'accepted',note:'Approved by the submitter.' }),{ code:'forbidden' })
    await service.reviewFeedback(reviewer,sent.id,{ version:1,status:'accepted',note:'Name correction supported by the registry.' })
    await service.saveCompany(reviewer,company.id,{ ...companyInput,version:1,name:'Invented Willow Studio' })
    assert.equal((await research.audit('company',company.id))[1].record.name,companyInput.name)
    assert.equal((await research.audit('feedback',sent.id))[1].record.body,feedback.body)
    const report = await community.submit(author,reportInput())
    const decision = (state,version,publishCampaignId = null) => ({ state,version,publishCampaignId,evidenceReviewed:!!publishCampaignId,note:'Synthetic moderation decision' })
    const linked = { ...registry,subject:campaign,category:'community',url:null,claim:'reference',domain:null,reportId:report.id }
    const linkedId = randomUUID()
    await assert.rejects(service.saveSource(reviewer,linkedId,linked),{ code:'invalid' })
    await community.moderate(reviewer,report.id,decision('under_review',1))
    await community.moderate(reviewer,report.id,decision('reviewed',2,campaign.id))
    await service.saveSource(reviewer,linkedId,linked)
    const visible = await service.detail('campaign',campaign.id)
    const allegation = visible.sources.find(({ category }) => category === 'community')
    assert.equal(allegation.interpretation,'allegation')
    assert.doesNotMatch(JSON.stringify(visible), /Private review material|opportunityUrl|reportId/u)
    const today = new Date().toISOString().slice(0,10)
    assert.equal((await community.snapshot(today,today)).totals.reports,1)
    await community.moderate(reviewer,report.id,decision('under_review',3))
    await community.moderate(reviewer,report.id,decision('corrected',4))
    assert.equal((await community.snapshot(today,today)).totals.reports,0)
    assert.ok(!(await service.detail('campaign',campaign.id)).sources.some(({ category }) => category === 'community'))
    await community.moderate(reviewer,report.id,decision('under_review',5))
    await community.moderate(reviewer,report.id,decision('rejected',6))
    assert.equal((await community.snapshot(today,today)).totals.reports,0)
    assert.ok(!(await service.detail('campaign',campaign.id)).sources.some(({ category }) => category === 'community'))
  } finally {
    await pool.end()
    try { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`) } finally { await admin.end() }
  }
})
