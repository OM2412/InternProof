import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { authorities, officialNavigation, reviewedOfficialLink } from '../src/features/complaints/authorities.ts'
import { maxAttachmentBytes, readTextAttachment } from '../src/features/complaints/attachments.ts'
import { complaintText, day, evidencePackage, expiryMs, newIncident, privateText, ready, redactText, reference } from '../src/features/complaints/incident.ts'
import { createPrivateStore } from '../src/features/complaints/private-store.ts'
import { stageReportExcerpt, takeReportExcerpt } from '../src/features/complaints/import-handoff.ts'

const fixture = () => ({ ...newIncident(), category:'impersonation',narrative:'An account using an invented company name asked me to pay a fee.',
  entries:[{ id:'b',date:'2026-04-02',detail:'I did not send any money.' },{ id:'a',date:'2026-04-01',detail:'I received a request for ₹500.' }],
  evidence:[{ id:'e',origin:'manual',text:'🌙 भर्ती शुल्क ₹500',reviewed:true }],
})
const db = (factory, name = 'isolation-test', now = Date.now) => createPrivateStore({ name,factory,secure:() => true,now })
const file = (data, name = 'excerpt.txt', type = 'text/plain') => new File([data],name,{ type })

function dbRequest(request) {
  return new Promise((resolve,reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
}

test('factual draft, chronological timeline, Hindi guidance, and exact evidence package round trip', () => {
  const incident = fixture()
  assert.equal(day('2024-02-29'), true)
  assert.equal(day('2026-02-29'), false)
  assert.equal(ready(incident),true)
  const draft = complaintText(incident)
  assert.match(draft,/not submitted/u)
  assert.ok(draft.indexOf('2026-04-01') < draft.indexOf('2026-04-02'))
  assert.match(complaintText(incident,'hi'),/भेजा नहीं गया/u)
  assert.equal(incident.reference,null)
  const manual = reference('cybercrime','NCRP-FIXTURE-001','2026-04-02')
  const pack = JSON.parse(evidencePackage({ ...incident,reference:manual },'en','2026-04-03T12:00:00Z'))
  assert.equal(pack.draft,draft)
  assert.deepEqual(pack.timeline, [{ date:'2026-04-01',detail:incident.entries[1].detail },{ date:'2026-04-02',detail:incident.entries[0].detail }])
  assert.deepEqual(pack.evidence,[{ origin:'manual',text:'🌙 भर्ती शुल्क ₹500' }])
  assert.doesNotMatch(JSON.stringify(pack),/NCRP-FIXTURE-001/u)
  assert.throws(() => complaintText({ ...incident,evidence:[{ ...incident.evidence[0],reviewed:false }] }),/review/iu)
  assert.equal(reference('cybercrime','NCRP-FIXTURE-001','invalid'),null)
  assert.equal(reference('invented-authority','ACK-001','2026-04-02'),null)
})

test('redaction handles labelled and standalone codes, cookies, emails, numbers and Unicode without altering safe wording', () => {
  const safe = '🌙 कृपया ₹500 भर्ती शुल्क दें।\r\nA fee was requested.'
  const mixed = `${safe}\nOTP:\n123456\nCookie: session=not-real\nफ़ोन के लिए student@example.invalid\nDigits 1111 2222 3333 4444\nＰａｓｓｗｏｒｄ: fixture\n१२३४५६`
  const result = redactText(mixed)
  assert.ok(result.startsWith(safe))
  for (const secret of ['123456','session=not-real','student@example.invalid','1111 2222','fixture','१२३४५६']) assert.ok(!result.includes(secret),secret)
  assert.equal(redactText(result),result)
  assert.equal(privateText('Hello\u0000there',100),false)
  assert.equal(ready({ ...fixture(),narrative:'Password: synthetic' }),false)
})

test('attachments are text-only, disabled before consent, bounded, and redacted before review', async () => {
  let read = false
  const blocked = { name:'example.txt',type:'text/plain',size:1,arrayBuffer:async () => { read = true; return new Uint8Array([1]).buffer } }
  await assert.rejects(readTextAttachment(blocked,false),/not enabled/u)
  assert.equal(read,false)
  for (const item of [file('<svg onload="example">'),file(new Uint8Array([0xff,0xfe])),file('x','a.exe'),file('x','a.txt','text/html'),
    file('x'.repeat(maxAttachmentBytes+1)),file(''),file('Hi\u0000test'),file('%PDF-fixture')]) await assert.rejects(readTextAttachment(item,true))
  assert.equal(await readTextAttachment(file('Recruitment fee ₹500\nOTP: 123456','case.log',''),true),'Recruitment fee ₹500\n[redacted]')
})

test('community handoff requires consent, redacts and consumes only once, and expires', () => {
  assert.equal(stageReportExcerpt('Recruitment concern',false,0),false)
  assert.equal(takeReportExcerpt(1),undefined)
  assert.equal(stageReportExcerpt('Recruitment concern\nPassword: example',true,1),true)
  assert.equal(takeReportExcerpt(2),'Recruitment concern\n[redacted]')
  assert.equal(takeReportExcerpt(3),undefined)
  stageReportExcerpt('Recruitment concern',true,10)
  assert.equal(takeReportExcerpt(60_010),undefined)
})

test('stored cases require secure context and consent, use ciphertext, and remain isolated by browser store', async () => {
  const factory = new IDBFactory()
  const store = db(factory)
  const draft = fixture()
  const insecure = createPrivateStore({ factory,secure:() => false })
  await assert.rejects(insecure.enable(true),/secure context/u)
  assert.deepEqual(await store.load(),{ consent:null,items:[] })
  await assert.rejects(store.enable(false),/consent/u)
  await assert.rejects(store.save(draft,'ungranted'),/permission changed/u)
  const { consent } = await store.enable(true)
  const saved = await store.save(draft,consent.generation)
  const reopened = db(factory)
  assert.deepEqual((await reopened.load()).items,[saved])
  assert.deepEqual((await db(new IDBFactory()).load()).items,[])
  const raw = await dbRequest(factory.open('isolation-test',1))
  const tx = raw.transaction(['consent','incidents'])
  const [key,row] = await Promise.all([dbRequest(tx.objectStore('consent').get('current')),dbRequest(tx.objectStore('incidents').get(saved.id))])
  assert.equal(key.key.extractable,false)
  assert.ok(row.data instanceof ArrayBuffer)
  assert.deepEqual(Object.keys(row).sort(),['data','id','iv','updatedAt','version'])
  assert.doesNotMatch(new TextDecoder().decode(row.data),/Recruitment|भर्ती/u)
  raw.close()
})

test('delete and revoke prevent stale writes; expiry purges stored records on next use', async () => {
  let now = 1_800_000_000_000
  const factory = new IDBFactory()
  const store = db(factory,'expiry',() => now)
  const { consent } = await store.enable(true)
  const saved = await store.save(fixture(),consent.generation)
  const other = db(factory,'expiry',() => now)
  const outcomes = await Promise.allSettled([store.save(saved,consent.generation),other.save(saved,consent.generation)])
  assert.equal(outcomes.filter(({ status }) => status === 'fulfilled').length,1)
  await other.remove(saved.id,consent.generation)
  await assert.rejects(store.save(saved,consent.generation),/no longer current|deleted/u)
  const second = await store.save(fixture(),consent.generation)
  now += expiryMs
  assert.deepEqual((await other.load()).items,[])
  await assert.rejects(store.save(second,consent.generation),/expired|deleted/u)
  await store.revoke()
  const next = await other.enable(true)
  assert.notEqual(next.consent.generation,consent.generation)
  await assert.rejects(store.save(fixture(),consent.generation),/permission changed/u)
  await other.revoke()
  assert.deepEqual(await store.load(),{ consent:null,items:[] })
})

test('official navigation uses fixed HTTPS targets only, has no referrer, and does not imply filing', () => {
  const expected = { cybercrime:'https://cybercrime.gov.in/',suspect:'https://cybercrime.gov.in/Webform/cyber_suspect.aspx',consumer:'https://consumerhelpline.gov.in/' }
  for (const [authority,href] of Object.entries(expected)) {
    assert.equal(authorities[authority].url,href)
    assert.equal(reviewedOfficialLink(authority,false),null)
    assert.deepEqual(reviewedOfficialLink(authority,true),{ href,...officialNavigation })
    const url = new URL(href)
    assert.equal(url.protocol,'https:'); assert.match(url.hostname,/\.gov\.in$/u)
    assert.equal(url.search,''); assert.equal(url.hash,''); assert.equal(url.username,''); assert.equal(url.password,'')
  }
  assert.deepEqual(officialNavigation,{ target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer' })
  const incident = fixture()
  const before = structuredClone(incident)
  for (const authority of Object.keys(expected)) reviewedOfficialLink(authority,true)
  assert.deepEqual(incident,before)
  assert.equal(authorities.cybercrime.phone,'1930'); assert.equal(authorities.consumer.phone,'1915')
  assert.equal(fixture().reference,null)
})
