import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { analyzeOpportunity } from '../../../src/analyze-opportunity.ts'
import { analyzeExtractedText, evidenceParts } from '../src/analyzer-adapter.ts'
import { extractRecruitmentText } from '../src/extraction.ts'
import { maximumTextLength, redactRecruitmentText } from '../src/privacy.ts'
import { parseContentRequest, parsePopupRequest, parseStartScan, senderRole, supportedPage, workspaceOrigin } from '../src/protocol.ts'
import { createStorage, defaultWorkspaceOrigin } from '../src/storage.ts'
import { extractDisplayDetails, findingMeta, readAnalysis, reportDraft } from '../src/view.ts'

const source = '🌙\r\nनमस्ते 👋🏽\nइंटर्नशिप के लिए ₹५०० रजिस्ट्रेशन फीस देनी होगी।'
const seen = '₹५०० रजिस्ट्रेशन फीस देनी होगी'
const id = 'mock-extension'
const popupUrl = `chrome-extension://${id}/popup.html`
const popupSender = { id, url: popupUrl }
const contentSender = { id, tab: { id: 5 }, frameId: 0, documentId: 'document', url: 'https://example.com/role' }

function text(data) { return { nodeType: 3, data } }
function element(localName, children = [], { style = {}, attrs = [] } = {}) {
  const node = {
    nodeType: 1, localName, style: { display: 'block', visibility: 'visible', whiteSpace: 'normal', ...style },
    matches: (query) => query.split(',').some((selector) => selector === localName || attrs.includes(selector)),
  }
  node.firstChild = children[0]
  children.forEach((child, index) => { child.nextSibling = children[index + 1] })
  return node
}
function document(children, range = null) {
  const body = element('body', children)
  return {
    body, documentElement: element('html', [body]), contentType: 'text/html',
    defaultView: { getComputedStyle: (node) => node.style },
    createRange: () => {
      let node
      return { selectNodeContents: (value) => { node = value }, getClientRects: () => node.layout ?? [{ width: 10, height: 12 }] }
    },
    getSelection: () => range && { rangeCount: 1, isCollapsed: false, getRangeAt: () => ({ cloneRange: () => range }) },
  }
}
function memoryStorage() {
  const values = new Map()
  return {
    get: async (keys) => Object.fromEntries(keys.map((key) => [key, structuredClone(values.get(key))])),
    set: async (items) => { for (const [key, value] of Object.entries(items)) values.set(key, structuredClone(value)) },
    remove: async (keys) => { for (const key of keys) values.delete(key) },
  }
}

test('page extraction skips private and hidden subtrees without even reading their text', async () => {
  const forbiddenText = () => ({ nodeType: 3, get data() { throw new Error('Read private text') } })
  const dom = document([
    element('script', [forbiddenText()]), element('form', [forbiddenText()]), element('input', [forbiddenText()]),
    element('textarea', [forbiddenText()]), element('div', [forbiddenText()], { attrs: ['[contenteditable]'] }),
    element('div', [forbiddenText()], { attrs: ['[hidden]'] }), element('div', [forbiddenText()], { attrs: ['[aria-hidden="true" i]'] }),
    element('div', [forbiddenText()], { style: { visibility: 'hidden' } }),
    element('div', [forbiddenText()], { style: { opacity: '0' } }),
    { nodeType: 3, layout: [{ width: 0, height: 0 }], get data() { throw new Error('Read text without visible layout') } },
    element('div', [forbiddenText()], { attrs: ['[data-internproof-preview]'] }),
    element('iframe', [forbiddenText()]),
    element('p', [text('🌙 Recruitment update')]),
    element('p', [text('Please pay '), element('strong', [text('a joining fee')], { style: { display: 'inline' } }), text(' to apply.')]),
    element('p', [text('OTP:'), element('br'), text('12-34 56')]),
  ])
  const result = await extractRecruitmentText(dom, 'page', new AbortController().signal)
  assert.match(result.text, /🌙 Recruitment update\nPlease pay a joining fee to apply\./u)
  assert.doesNotMatch(result.text, /OTP|12-34 56/u)
  assert.equal(result.limited, false)
  assert.equal(analyzeExtractedText(result.text).kind, 'payment demand')
})

test('selection is sliced at UTF-16 boundaries, does not fall back to the whole page, and omits credential fragments', async () => {
  const selected = text(`✂️ ${source} ✂️`)
  const root = element('pre', [selected], { style: { whiteSpace: 'pre-wrap' } })
  const outside = { nodeType: 3, get data() { throw new Error('Read outside selection') } }
  const range = { startContainer: selected, startOffset: '✂️ '.length, endContainer: selected, endOffset: '✂️ '.length + source.length, intersectsNode: (node) => node === root || node === selected }
  const signal = new AbortController().signal
  assert.deepEqual(await extractRecruitmentText(document([outside, root], range), 'selection', signal), { text: source, limited: false })
  assert.deepEqual(await extractRecruitmentText(document([outside]), 'selection', signal), { unavailable: 'selection' })
  const secret = text('Your password is abc-xyz!')
  const selectedSecret = { startContainer: secret, startOffset: 17, endContainer: secret, endOffset: secret.data.length, intersectsNode: () => true }
  assert.equal((await extractRecruitmentText(document([secret], selectedSecret), 'selection', signal)).text, '')
})

test('extraction can be canceled between batches and drops incomplete lines at the scan limit', async () => {
  const controller = new AbortController()
  const dom = document(Array.from({ length: 850 }, () => element('p', [text('visible recruitment text')])))
  const operation = extractRecruitmentText(dom, 'page', controller.signal)
  controller.abort()
  await assert.rejects(operation, { name: 'AbortError' })
  const limited = await extractRecruitmentText(document([element('p', [text('Complete line')]), element('p', [text('a'.repeat(maximumTextLength + 1))])]), 'page', new AbortController().signal)
  assert.deepEqual(limited, { text: 'Complete line\n', limited: true })
})

test('redaction removes labelled credentials, tokens, OTPs and continuations without rewriting retained evidence', () => {
  const mixed = `Password:\r\n#p@ss!\r\n${source}\nYour login code is 123456\nBearer abcdefghijk\nओटीपी ४६७८९०\n 000-111 `
  const result = redactRecruitmentText(mixed)
  assert.ok(result.includes(source))
  assert.doesNotMatch(result, /p@ss|123456|abcdefghijk|४६७८९०|000-111/u)
  assert.equal(redactRecruitmentText(result), result)
  assert.equal(redactRecruitmentText('Pay a registration fee of ₹1200'), 'Pay a registration fee of ₹1200')
})

test('adapter preserves canonical classifications, explanations, and exact multilingual evidence', () => {
  for (const value of [source, 'No application fee is required.', 'Monthly stipend: ₹5,000', 'An optional paid course.', 'Details to follow.']) {
    const analysis = analyzeExtractedText(value)
    assert.deepEqual(analysis, analyzeOpportunity(value))
    assert.deepEqual(readAnalysis({ ok: true, analysis }, value), analysis)
  }
  const analysis = analyzeExtractedText(source)
  assert.deepEqual(analysis.evidence, { start: source.indexOf(seen), end: source.indexOf(seen) + seen.length, text: seen })
  assert.equal(evidenceParts(source, analysis.evidence)[1], seen)
  assert.equal(evidenceParts(source, analysis.evidence).join(''), source)
  assert.equal(readAnalysis({ ok: true, analysis: { ...analysis, evidence: { ...analysis.evidence, start: 0 } } }, source), null)
  assert.match(reportDraft(analysis), /Original source and date:/u)
  assert.ok(reportDraft(analysis).includes(seen))
})

test('extension storage persists only bounded findings and a validated workspace origin', async () => {
  const area = memoryStorage()
  const repo = createStorage(area, () => '2026-04-03T00:00:00Z')
  const analysis = analyzeExtractedText(source)
  await Promise.all(Array.from({ length: 34 }, () => repo.save(analysis)))
  const reopened = createStorage(area)
  const findings = await reopened.list()
  assert.equal(findings.length, 30)
  const { id: savedId, ...savedFinding } = findings[0]
  assert.match(savedId, /^[a-f\d-]{36}$/u)
  assert.equal((await reopened.list())[0].id, savedId)
  assert.deepEqual(savedFinding, { kind: analysis.kind, explanation: analysis.explanation, evidence: seen, savedAt: '2026-04-03T00:00:00Z' })
  assert.ok(!JSON.stringify(findings).includes(source))
  assert.equal(await reopened.getOrigin(), defaultWorkspaceOrigin)
  await assert.rejects(repo.setOrigin('javascript:alert(1)'))
  await repo.setOrigin('https://example.com/')
  assert.equal(await reopened.getOrigin(), 'https://example.com')
  await repo.clear()
  assert.deepEqual(await reopened.list(), [])
})

test('validates scope, sender role, payload size and URL boundaries', () => {
  assert.deepEqual(parsePopupRequest({ type: 'start', mode: 'page' }), { type: 'start', mode: 'page' })
  assert.equal(parsePopupRequest({ type: 'start', mode: 'automatic' }), null)
  assert.equal(parsePopupRequest({ type: 'analyze', text: source }), null)
  assert.equal(parseContentRequest({ type: 'start', mode: 'page' }), null)
  assert.equal(parseContentRequest({ type: 'save', text: ' ' }), null)
  assert.equal(parseContentRequest({ type: 'save', text: 'x'.repeat(maximumTextLength + 1) }), null)
  assert.equal(parseStartScan({ type: 'show-scan', mode: {} }), null)
  assert.equal(senderRole(contentSender, id, popupUrl), 'content')
  assert.equal(senderRole({ ...contentSender, frameId: 1 }, id, popupUrl), null)
  assert.equal(senderRole({ ...contentSender, documentId: undefined }, id, popupUrl), null)
  assert.equal(senderRole({ ...popupSender, id: 'untrusted' }, id, popupUrl), null)
  assert.equal(senderRole(popupSender, id, popupUrl), 'popup')
  for (const url of ['chrome://extensions', 'edge://settings', 'file:///offer.html', 'https://example.com/role.pdf?access=abc', 'https://chromewebstore.google.com/detail/abcd', 'https://microsoftedge.microsoft.com/addons/']) {
    assert.equal(supportedPage(url), false)
  }
  assert.equal(supportedPage(contentSender.url), true)
  for (const url of ['http://remote.example', 'https://user:pass@example.com', 'https://example.com/?text=private', 'javascript:alert(1)']) assert.equal(workspaceOrigin(url), null)
  assert.equal(workspaceOrigin('http://localhost:5173/'), defaultWorkspaceOrigin)
})

test('worker injects only on explicit popup start, refuses unredacted payloads, and opens a clean handoff URL', async () => {
  let listener
  let navigateOnInjection = false
  let activeUrl = contentSender.url
  const calls = []
  const area = memoryStorage()
  const chrome = {
    runtime: { id, getURL: () => popupUrl, onMessage: { addListener: (callback) => { listener = callback } } },
    tabs: {
      query: async () => [{ id: 5, url: activeUrl }],
      sendMessage: async (...args) => { calls.push(['message', ...args]); return true },
      create: async (value) => { calls.push(['open', value]) },
    },
    scripting: { executeScript: async (value) => {
      calls.push(['inject', value])
      if (navigateOnInjection) activeUrl = 'https://example.com/different-page'
      return [{ frameId: 0, documentId: 'document' }]
    } },
    storage: { local: { ...area, setAccessLevel: async (value) => { calls.push(['access', value]) } } },
  }
  globalThis.chrome = chrome
  try {
    await import('../src/worker.ts')
    const send = (message, sender) => new Promise((resolve) => {
      if (!listener(message, sender, resolve)) resolve(undefined)
    })
    assert.deepEqual(calls, [['access', { accessLevel: 'TRUSTED_CONTEXTS' }]])
    assert.equal(await send({ type: 'start', mode: 'page' }, { ...popupSender, id: 'other-extension' }), undefined)
    assert.deepEqual(await send({ type: 'start', mode: 'page' }, contentSender), { ok: false, error: 'invalid' })
    assert.equal(calls.length, 1)
    assert.deepEqual(await send({ type: 'start', mode: 'selection' }, popupSender), { ok: true })
    assert.deepEqual(calls.slice(1), [
      ['inject', { target: { tabId: 5, frameIds: [0] }, files: ['content.js'] }],
      ['message', 5, { type: 'show-scan', mode: 'selection' }, { documentId: 'document' }],
    ])
    navigateOnInjection = true
    assert.deepEqual(await send({ type: 'start', mode: 'page' }, popupSender), { ok: false, error: 'unsupported' })
    assert.equal(calls.filter(([action]) => action === 'message').length, 1)
    assert.deepEqual(await send({ type: 'save', text: 'Password: abcXYZ' }, contentSender), { ok: false, error: 'invalid' })
    assert.deepEqual(await createStorage(area).list(), [])
    assert.deepEqual(await send({ type: 'analyze', text: source }, contentSender), { ok: true, analysis: analyzeOpportunity(source) })
    assert.deepEqual(await createStorage(area).list(), [])
    assert.deepEqual(await send({ type: 'open-workspace', text: source }, contentSender), { ok: true })
    assert.deepEqual(calls.at(-1), ['open', { url: `${defaultWorkspaceOrigin}/workspace/reviews` }])
    assert.deepEqual(await send({ type: 'open-reports', text: source }, contentSender), { ok: true })
    assert.deepEqual(calls.at(-1), ['open', { url: `${defaultWorkspaceOrigin}/workspace/reports` }])
  } finally { delete globalThis.chrome }
})

test('source manifest keeps minimal MV3 permissions, no automatic injection, and only local opt-in sync', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'))
  assert.equal(manifest.manifest_version, 3)
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage'])
  assert.deepEqual(manifest.background, { service_worker: 'worker.js' })
  assert.equal(manifest.action.default_popup, 'popup.html')
  for (const key of ['host_permissions', 'optional_host_permissions', 'optional_permissions', 'content_scripts', 'externally_connectable', 'web_accessible_resources']) assert.ok(!(key in manifest))
  assert.equal(manifest.content_security_policy.extension_pages.split('; ').find((entry) => entry.startsWith('connect-src')), 'connect-src http://localhost:8787')
})

test('display detail extraction surfaces only explicitly stated amount, purpose, and method', () => {
  const sample =
    'Congratulations! You have been selected for a Software Developer Internship. ' +
    'To confirm your position, pay a refundable registration fee of ₹2,500. ' +
    'Send the payment through UPI before the deadline.'
  const analysis = analyzeExtractedText(sample)
  assert.equal(analysis.kind, 'payment demand')
  assert.deepEqual(extractDisplayDetails(sample, analysis), {
    amount: '₹2,500',
    purpose: 'refundable registration fee',
    method: 'UPI',
  })
  assert.equal(findingMeta[analysis.kind].tone, 'caution')

  const noFee = 'No registration fee is required.'
  assert.deepEqual(extractDisplayDetails(noFee, analyzeExtractedText(noFee)), {
    amount: null,
    purpose: 'registration fee',
    method: null,
  })

  const vague = 'Details to follow soon.'
  assert.deepEqual(extractDisplayDetails(vague, analyzeExtractedText(vague)), {
    amount: null,
    purpose: null,
    method: null,
  })
})
