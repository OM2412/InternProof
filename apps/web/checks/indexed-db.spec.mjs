import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { analyzePastedOpportunity } from '../src/features/workspace/analyzer-adapter.ts'
import { createIndexedDbRepository } from '../src/features/workspace/indexed-db.ts'
import { DuplicateApplicationError, MissingWorkspaceRecordError } from '../src/features/workspace/repository.ts'

const firstTime = '2026-04-03T12:00:00.000Z'
const secondTime = '2026-04-04T12:00:00.000Z'
const draft = { company: 'Example Labs', position: 'Intern', sourceUrl: 'https://example.com/', deadline: '2026-04-20', status: 'saved', notes: 'Private' }
const source = '🌙\r\nइंटर्नशिप के लिए ₹५०० रजिस्ट्रेशन फीस देनी होगी।'

test('versioned storage preserves exact scans and applications across connection reopens', async () => {
  const factory = new IDBFactory()
  const repo = createIndexedDbRepository({ factory, now: () => firstTime })
  assert.deepEqual(await repo.load(), { scans: [], applications: [] })
  const analysis = analyzePastedOpportunity(source)
  const scan = await repo.addScan(source, analysis)
  await repo.saveOpportunity(scan.id, true)
  await repo.addApplication(draft)

  const reopened = createIndexedDbRepository({ factory })
  const { scans, applications } = await reopened.load()
  assert.deepEqual(scans, [{ ...scan, saved: true }])
  const { start, end, text } = scans[0].analysis.evidence
  assert.equal(source.slice(start, end), text)
  assert.equal(applications[0].notes, draft.notes)
  assert.equal(applications[0].deadline, draft.deadline)
  assert.deepEqual(applications[0].history, [{ from: null, to: 'saved', at: firstTime }])
  assert.equal('identity' in applications[0], false)
  await reopened.saveOpportunity(scan.id, false)
  assert.equal((await reopened.load()).scans[0].saved, false)
})

test('case-normalized duplicates are blocked atomically across connections, on edit, and after archiving', async () => {
  const factory = new IDBFactory()
  const repo = createIndexedDbRepository({ factory, now: () => firstTime })
  const competing = createIndexedDbRepository({ factory, now: () => firstTime })
  const results = await Promise.allSettled([
    repo.addApplication(draft),
    competing.addApplication({ ...draft, company: ' example   LABS ', position: ' INTERN ' }),
  ])
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1)
  assert.ok(results.some((item) => item.status === 'rejected' && item.reason instanceof DuplicateApplicationError))
  const [original] = (await repo.load()).applications
  await repo.archiveApplication(original.id, true)
  await assert.rejects(repo.addApplication(draft), DuplicateApplicationError)
  await repo.addApplication({ ...draft, position: 'Second role' })
  const [, second] = (await repo.load()).applications
  await assert.rejects(repo.editApplication(second.id, draft), DuplicateApplicationError)
  assert.deepEqual((await repo.load()).applications[1], second)
})

test('stage transitions and metadata updates commit once; archive, restore, deletion and clearing persist', async () => {
  const factory = new IDBFactory()
  const repo = createIndexedDbRepository({ factory, now: () => secondTime })
  await repo.addApplication(draft)
  const [record] = (await repo.load()).applications
  await repo.archiveApplication(record.id, true)
  assert.equal((await repo.load()).applications[0].archivedAt, secondTime)
  await repo.archiveApplication(record.id, false)
  await repo.moveApplication(record.id, 'applied')
  await repo.moveApplication(record.id, 'applied')
  await repo.editApplication(record.id, { ...draft, status: 'interview', notes: 'Updated' })
  const [updated] = (await repo.load()).applications
  assert.equal(updated.archivedAt, null)
  assert.equal(updated.notes, 'Updated')
  assert.equal(updated.status, 'interview')
  assert.deepEqual(updated.history.map(({ to }) => to), ['saved', 'applied', 'interview'])

  await repo.addApplication({ ...draft, position: 'Second role' })
  await repo.deleteApplication(record.id)
  assert.deepEqual((await repo.load()).applications.map(({ position }) => position), ['Second role'])
  await assert.rejects(repo.moveApplication(record.id, 'offer'), MissingWorkspaceRecordError)
  const scan = await repo.addScan(source, analyzePastedOpportunity(source))
  await repo.clear()
  assert.deepEqual(await createIndexedDbRepository({ factory }).load(), { scans: [], applications: [] })
  await assert.rejects(repo.saveOpportunity(scan.id, true), MissingWorkspaceRecordError)
})

test('upgrading the Phase 03 store keeps local records and creates atomic private sync links', async () => {
  const factory = new IDBFactory()
  const name = 'phase03-upgrade'
  await new Promise((resolve, reject) => {
    const opening = factory.open(name, 1)
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('applications', { keyPath: 'id', autoIncrement: true }).createIndex('byCompanyAndPosition', 'identity', { unique: true })
      const scans = opening.result.createObjectStore('scans', { keyPath: 'id', autoIncrement: true })
      scans.add({ source, analysis: analyzePastedOpportunity(source), saved: true, scannedAt: firstTime })
    }
    opening.onsuccess = () => { opening.result.close(); resolve() }
    opening.onerror = () => reject(opening.error)
  })
  const first = createIndexedDbRepository({ factory, name })
  const second = createIndexedDbRepository({ factory, name })
  assert.equal((await first.load()).scans[0].source, source)
  const update = (previous) => ({ id: previous?.id ?? crypto.randomUUID(), version: (previous?.version ?? 0) + 1 })
  await Promise.all([first.link('copy', update), second.link('copy', update)])
  assert.equal((await second.link('copy')).version, 2)
  assert.deepEqual(Object.keys(await first.load()), ['scans', 'applications'])
  await first.clear()
  assert.equal(await second.link('copy'), undefined)
})
