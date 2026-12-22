import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import pg from 'pg'
import { migrate } from '../src/infrastructure/migrations.ts'
import { createPgRepository } from '../src/infrastructure/pg-repository.ts'
import { createCommunityRepository } from '../src/infrastructure/pg-community.ts'
import { createCommunityService } from '../src/application/community-service.ts'
import { createSyncService } from '../src/application/sync-service.ts'
import { createServer } from '../src/http/server.ts'
import { reportInput } from './community-fixtures.mjs'

const database = process.env.TEST_DATABASE_URL
const syntheticIssuer = 'https://issuer.example.invalid'
const review = (state, version, publishCampaignId = null) => ({ state, version, publishCampaignId, evidenceReviewed: !!publishCampaignId, note: 'Reviewed the synthetic example.' })

async function connectedStream(url, signal) {
  const response = await fetch(`${url}/v1/intelligence/events`, { signal })
  assert.equal(response.status, 200)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let data = ''
  return async (event) => {
    while (!data.includes(event)) {
      const piece = await reader.read()
      assert.equal(piece.done, false)
      data += decoder.decode(piece.value, { stream: true })
    }
  }
}

test('real PostgreSQL community transactions, public counts, and two live SSE clients', { skip: !database && 'Set TEST_DATABASE_URL for PostgreSQL 16+.', timeout: 25_000 }, async () => {
  const admin = new pg.Pool({ connectionString: database, connectionTimeoutMillis: 3000 })
  const schema = `test_${randomUUID().replaceAll('-', '')}`
  const pool = new pg.Pool({ connectionString: database, options: `-c search_path=${schema}`, connectionTimeoutMillis: 3000 })
  const controller = new AbortController()
  let app
  try {
    await admin.query(`CREATE SCHEMA ${schema}`)
    await migrate(pool)
    const base = createPgRepository(pool)
    const repo = createCommunityRepository(pool)
    const person = async (subject) => (await base.account({ issuer: syntheticIssuer, subject })).id
    const [alice, bob, moderator] = await Promise.all([person('alice'), person('bob'), person('moderator')])
    const result = await pool.query(`WITH example AS (
      INSERT INTO company_identities(normalized_name,display_name) VALUES ('synthetic-labs','Synthetic Labs') RETURNING id
    ), campaign AS (INSERT INTO recruitment_campaigns(company_identity_id,internal_label) SELECT id,'private fixture label' FROM example RETURNING id)
    INSERT INTO public_campaign_catalog(id,public_label,attribution) SELECT id,'Synthetic campaign','possible_impersonation' FROM campaign RETURNING id`)
    const campaign = result.rows[0].id
    app = createServer(createSyncService(base, { verify: async () => { throw Error('No external provider required for public SSE test') } }),
      { community: createCommunityService(repo, true) })
    const url = await app.listen({ host: '127.0.0.1', port: 0 })
    const [first, second] = await Promise.all([connectedStream(url, controller.signal), connectedStream(url, controller.signal)])
    await Promise.all([first('id: 0\nevent: reset'), second('id: 0\nevent: reset')])
    const input = reportInput()
    const [report, replay] = await Promise.all([repo.submit(alice, input), repo.submit(alice, input)])
    assert.equal(report.id, replay.id)
    await assert.rejects(repo.submit(alice, reportInput({ description: 'This duplicates the same listing and category.' })), { code: 'conflict' })
    await assert.rejects(repo.detail(bob, report.id), { code: 'not_found' })
    const next = await repo.submit(alice, reportInput({ category: 'impersonation' }))
    const other = await repo.submit(bob, input)
    assert.equal((await app.inject('/v1/intelligence')).json().totals.reports, 0)
    await repo.moderate(moderator, report.id, review('under_review', 1))
    const decisions = await Promise.allSettled([repo.moderate(moderator, report.id, review('reviewed', 2, campaign)), repo.moderate(moderator, report.id, review('reviewed', 2, campaign))])
    assert.equal(decisions.filter(({ status }) => status === 'fulfilled').length, 1)
    assert.equal(decisions.find(({ status }) => status === 'rejected').reason.code, 'conflict')
    await Promise.all([first('id: 1\nevent: aggregate'), second('id: 1\nevent: aggregate')])
    for (const item of [next, other]) {
      await repo.moderate(moderator, item.id, review('under_review', 1))
      await repo.moderate(moderator, item.id, review('reviewed', 2, campaign))
    }
    const snapshot = (await app.inject('/v1/intelligence')).json()
    assert.deepEqual(snapshot.totals, { reports: 3, uniqueReporters: 2, evidenceReviewed: 3 })
    assert.deepEqual(snapshot.categories.map(({ reports }) => reports).sort(), [1, 2])
    assert.equal(snapshot.campaigns[0].uniqueReporters, 2)
    assert.doesNotMatch(JSON.stringify(snapshot), /private fixture|Invented recruiting desk|joining fee/u)
    assert.deepEqual(await repo.revisions(1), { head: 3, revisions: [2, 3], reset: false })
    await repo.challenge(alice, report.id, { kind: 'correction', description: 'The listing was posted under a different name.' })
    await repo.moderate(moderator, report.id, review('under_review', 4))
    await repo.moderate(moderator, report.id, review('corrected', 5))
    assert.equal((await app.inject('/v1/intelligence')).json().totals.reports, 2)
  } finally {
    controller.abort()
    if (app) await app.close()
    await pool.end()
    try { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`) } finally { await admin.end() }
  }
})
