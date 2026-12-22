import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import pg from 'pg'
import { migrate } from '../src/infrastructure/migrations.ts'
import { createPgRepository } from '../src/infrastructure/pg-repository.ts'

const url = process.env.TEST_DATABASE_URL

test('real PostgreSQL migrations, owner constraints, transactional sync and evidence', { skip: !url && 'Set TEST_DATABASE_URL to a disposable PostgreSQL 16+ database.' }, async () => {
  const bootstrap = new pg.Pool({ connectionString: url })
  const schema = `test_${randomUUID().replaceAll('-', '')}`
  let pool
  try {
    await bootstrap.query(`CREATE SCHEMA ${schema}`)
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` })
    const repo = createPgRepository(pool)
    await migrate(pool)
    await migrate(pool)
    assert.equal(await repo.ready(), true)
    const alice = await repo.account({ issuer: 'https://synthetic.invalid', subject: 'a' })
    const bob = await repo.account({ issuer: 'https://synthetic.invalid', subject: 'b' })
    assert.deepEqual(await repo.account({ issuer: 'https://synthetic.invalid', subject: 'a' }), alice)
    const id = randomUUID()
    const data = { company: 'Synthetic Labs', position: 'Intern', status: 'saved', deadline: '2030-01-01', archived: false }
    const first = { mutationId: randomUUID(), expectedVersion: 0, data }
    const [one, retry] = await Promise.all([repo.mutate(alice.id, 'applications', id, first), repo.mutate(alice.id, 'applications', id, first)])
    assert.deepEqual(one, retry)
    assert.equal(one.receipt.version, 1)
    assert.equal(await repo.get(bob.id, 'applications', id), null)
    assert.equal((await repo.mutate(bob.id, 'applications', id, { ...first, expectedVersion: 1 })).conflict, true)
    const target = { mutationId: randomUUID(), expectedVersion: 1, data: { ...data, status: 'interview', archived: true } }
    assert.equal((await repo.mutate(alice.id, 'applications', id, target)).receipt.version, 2)
    assert.deepEqual((await repo.list(alice.id, 'applications', null)).items[0].data, target.data)
    assert.equal((await pool.query('SELECT 1 FROM application_status_history')).rowCount, 2)
    assert.equal((await pool.query('SELECT 1 FROM audit_events')).rowCount, 2)
    const scanId = randomUUID()
    const excerpt = '₹५०० रजिस्ट्रेशन फीस देनी होगी'
    const finding = { kind: 'payment demand', evidence: { text: excerpt, start: 0, end: excerpt.length } }
    await repo.mutate(alice.id, 'scans', scanId, { mutationId: randomUUID(), expectedVersion: 0, data: finding })
    assert.deepEqual((await repo.get(alice.id, 'scans', scanId)).data, finding)
    await assert.rejects(pool.query('INSERT INTO reports(owner_id,scan_id) VALUES ($1,$2)', [bob.id, scanId]), { code: '23503' })
    await repo.mutate(alice.id, 'scans', scanId, { mutationId: randomUUID(), expectedVersion: 1, data: null })
    assert.equal(await repo.get(alice.id, 'scans', scanId), null)
    assert.equal((await pool.query('SELECT 1 FROM evidence_spans')).rowCount, 0)
    await repo.mutate(alice.id, 'applications', id, { mutationId: randomUUID(), expectedVersion: 2, data: null })
    assert.equal(await repo.get(alice.id, 'applications', id), null)
    assert.equal((await pool.query('SELECT 1 FROM application_status_history')).rowCount, 0)
  } finally {
    if (pool) await pool.end()
    try { await bootstrap.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`) } finally { await bootstrap.end() }
  }
})
