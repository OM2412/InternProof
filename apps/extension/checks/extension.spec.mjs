import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { analyzeOpportunity } from '../../../src/analyze-opportunity.ts'
import { analyzeExtractedText, evidenceParts } from '../src/analyzer-adapter.ts'
import { extractRecruitmentText } from '../src/extraction.ts'
import { calculateInsights } from '../src/insights.ts'
import { maximumTextLength, redactRecruitmentText } from '../src/privacy.ts'
import { parseContentRequest, parsePopupRequest, parseStartScan, senderRole, supportedPage, workspaceOrigin } from '../src/protocol.ts'
import { analyzeResumeMatch, extractPdfText, readResumeFile } from '../src/resume-match.ts'
import { createStorage, defaultWorkspaceOrigin, maximumResumeLength } from '../src/storage.ts'
import { evidenceSnippet, extractDisplayDetails, findingMeta, readAnalysis, reportDraft } from '../src/view.ts'
import { routes } from '../../web/src/app/routes.ts'

const source = '🌙\r\nनमस्ते 👋🏽\nइंटर्नशिप के लिए ₹५०० रजिस्ट्रेशन फीस देनी होगी।'
const seen = '₹५०० रजिस्ट्रेशन फीस देनी होगी'
const id = 'mock-extension'
const popupUrl = `chrome-extension://${id}/popup.html`
const popupSender = { id, url: popupUrl }
const contentSender = { id, tab: { id: 5 }, frameId: 0, documentId: 'document', url: 'https://example.com/role' }

function text(data) {
  return {
    nodeType: 3,
    data,
    cloneNode: () => text(data),
    get textContent() { return this.data },
    get parentElement() { return this.parent ?? null },
  }
}

function selectorMatches(node, selector) {
  const value = selector.trim()
  if (node.attrs?.has(value)) return true
  if (value === node.localName || value === '*') return true
  if (value.startsWith('.') && !value.includes(' ')) return node.classes?.has(value.slice(1)) ?? false
  if (value.startsWith('#')) return node.id === value.slice(1)
  const attribute = /^\[([\w-]+)(?:\*?=["']([^"']+)["']\s*(i)?|)\]$/iu.exec(value)
  if (attribute) {
    const [, name, expected, insensitive] = attribute
    if (!node.attributes?.has(name)) return false
    if (expected === undefined) return true
    const actual = node.attributes.get(name)
    const left = insensitive ? actual.toLowerCase() : actual
    const right = insensitive ? expected.toLowerCase() : expected
    return value.includes('*=') ? left.includes(right) : left === right
  }
  return false
}

function element(localName, children = [], { style = {}, attrs = [] } = {}) {
  const node = {
    nodeType: 1, localName, style: { display: 'block', visibility: 'visible', whiteSpace: 'normal', ...style },
    attrs: new Set(attrs),
    classes: new Set(),
    attributes: new Map(),
    children: [],
    matches(query) { return query.split(',').some((selector) => selectorMatches(this, selector)) },
    cloneNode(deep = false) {
      const copy = element(this.localName, [], { style: { ...this.style }, attrs: [...this.attrs] })
      copy.classes = new Set(this.classes)
      copy.attributes = new Map(this.attributes)
      copy.id = this.id
      copy.className = this.className
      if (deep) copy.append(...this.children.map((child) => child.cloneNode(true)))
      return copy
    },
    append(...nodes) {
      this.children.push(...nodes)
      linkChildren(this)
    },
    appendChild(child) { this.append(child); return child },
    remove() {
      const parent = this.parentElement
      if (!parent) return
      parent.children = parent.children.filter((child) => child !== this)
      linkChildren(parent)
    },
    querySelectorAll(query) { return descendants(this).filter((child) => child.nodeType === 1 && child.matches(query)) },
    querySelector(query) { return this.querySelectorAll(query)[0] ?? null },
    get textContent() { return this.children.map((child) => child.textContent ?? '').join('') },
    set textContent(value) { this.children = [text(value)]; linkChildren(this) },
    get parentElement() { return this.parent ?? null },
  }
  node.children = children
  linkChildren(node)
  return node
}

function linkChildren(parent) {
  parent.firstChild = parent.children[0]
  parent.children.forEach((child, index) => {
    child.parent = parent
    child.nextSibling = parent.children[index + 1]
  })
}

function descendants(root) {
  const found = []
  const stack = [...root.children].reverse()
  while (stack.length) {
    const node = stack.pop()
    found.push(node)
    if (node.nodeType === 1) stack.push(...node.children.slice().reverse())
  }
  return found
}

function document(children, range = null, hostname = 'example.com') {
  const body = element('body', children)
  const documentElement = element('html', [body])
  function querySelector(selector) {
    return querySelectorAll(selector)[0] ?? null
  }
  function querySelectorAll(selector) {
    return [documentElement, ...descendants(documentElement)].filter((node) => node.nodeType === 1 && node.matches(selector))
  }
  function createElement(localName) {
    return element(localName)
  }
  function createTextNode(value) {
    return text(value)
  }
  return {
    body, documentElement, contentType: 'text/html', location: { hostname },
    querySelector, querySelectorAll, createElement, createTextNode,
    defaultView: { getComputedStyle: (node) => node.style, matchMedia: () => ({ matches: false }) },
    createRange: () => {
      let node
      return { selectNodeContents: (value) => { node = value }, getClientRects: () => node.layout ?? [{ width: 10, height: 12 }] }
    },
    getSelection: () => range && { rangeCount: 1, isCollapsed: false, getRangeAt: () => ({ cloneRange: () => range }) },
  }
}

function parseHtmlFixture(markup, hostname) {
  const root = element('fixture-root')
  const stack = [root]
  const voidElements = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
  const tokens = markup.matchAll(/<!--[\s\S]*?-->|<\/?[a-z][^>]*>|[^<]+/giu)
  for (const [token] of tokens) {
    if (token.startsWith('<!--')) continue
    if (token.startsWith('</')) {
      const closing = /^<\/([a-z][\w-]*)/iu.exec(token)?.[1]?.toLowerCase()
      while (stack.length > 1 && stack.at(-1).localName !== closing) stack.pop()
      if (stack.length > 1) stack.pop()
      continue
    }
    if (token.startsWith('<')) {
      const tag = /^<([a-z][\w-]*)/iu.exec(token)?.[1]?.toLowerCase()
      if (!tag) continue
      const attrs = new Map()
      const attributeText = token.slice(tag.length + 1, -1)
      for (const match of attributeText.matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gu)) {
        const name = match[1].toLowerCase()
        attrs.set(name, match[2] ?? match[3] ?? match[4] ?? '')
      }
      const classes = new Set((attrs.get('class') ?? '').split(/\s+/u).filter(Boolean))
      const selectors = [...classes].map((name) => `.${name}`)
      if (attrs.has('id')) selectors.push(`#${attrs.get('id')}`)
      for (const [name, value] of attrs) selectors.push(value ? `[${name}]` : `[${name}]`)
      const node = element(tag, [], { attrs: selectors })
      node.classes = classes
      node.attributes = attrs
      node.id = attrs.get('id') ?? ''
      node.className = attrs.get('class') ?? ''
      stack.at(-1).append(node)
      if (!voidElements.has(tag) && !token.endsWith('/>')) stack.push(node)
      continue
    }
    const decoded = token.replace(/&amp;/gu, '&').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>')
    stack.at(-1).append(text(decoded))
  }
  return document(root.children, null, hostname)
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

test('page extraction prefers a job description container and excludes navigation chrome', async () => {
  const forbiddenText = () => ({ nodeType: 3, get data() { throw new Error('Read excluded page chrome') } })
  const dom = document([
    element('nav', [forbiddenText()]),
    element('header', [forbiddenText()]),
    element('main', [text('Generic page content should not replace the job detail.')]),
    element('div', [text('Software Engineer Intern. Required: Python and React. Remote role.')], {
      attrs: ['.jobs-description__content'],
    }),
    element('footer', [forbiddenText()]),
    element('aside', [forbiddenText()]),
    element('div', [forbiddenText()], { attrs: ['[role="complementary"]'] }),
  ])
  const result = await extractRecruitmentText(dom, 'page', new AbortController().signal)
  assert.equal(result.text, 'Software Engineer Intern. Required: Python and React. Remote role.')
  assert.doesNotMatch(result.text, /Generic page|navigation|footer/u)

  const genericMain = await extractRecruitmentText(document([
    element('p', [text('Body content outside the listing.')]),
    element('article', [text('Secondary article content.')]),
    element('main', [text('Primary main listing.')]),
  ]), 'page', new AbortController().signal)
  assert.equal(genericMain.text, 'Primary main listing.')
})

test('LinkedIn extraction isolates the active job and removes sponsored and Premium content', async () => {
  const markup = await readFile(new URL('./fixtures/linkedin-two-pane.html', import.meta.url), 'utf8')
  const dom = parseHtmlFixture(markup, 'www.linkedin.com')
  const result = await extractRecruitmentText(dom, 'page', new AbortController().signal)
  assert.equal(result.scopeLabel, 'Active LinkedIn job listing (sidebars & promotions filtered)')
  assert.ok(result.filteredCount > 0, JSON.stringify({ text: result.text, filteredCount: result.filteredCount }))
  assert.ok(result.targetElement)
  assert.match(result.text, /HCLTech Walk-In Fresher/u)
  assert.match(result.text, /Walk in directly/u)
  assert.doesNotMatch(result.text, /Unrelated office coordinator|Sponsored opportunity|registration fee|₹5000|Premium|₹0|free trial/u)

  const analysis = analyzeExtractedText(result.text)
  assert.equal(analysis.kind, 'insufficient evidence')
  assert.equal(analysis.evidence, null)
  assert.equal(calculateInsights(result.text, analysis.kind, 'www.linkedin.com')[3].score, 100)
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
  assert.equal(defaultWorkspaceOrigin, 'https://intern-proof-nine.vercel.app')
  assert.equal(await reopened.getOrigin(), 'https://intern-proof-nine.vercel.app')
  await assert.rejects(repo.setOrigin('javascript:alert(1)'))
  await repo.setOrigin('https://example.com/')
  assert.equal(await reopened.getOrigin(), 'https://example.com')
  await repo.setResumeText('Python · React · portfolio')
  assert.equal(await reopened.getResumeText(), 'Python · React · portfolio')
  await assert.rejects(repo.setResumeText('x'.repeat(maximumResumeLength + 1)), /local storage limit/u)
  await repo.clearResumeText()
  assert.equal(await reopened.getResumeText(), '')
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
  assert.equal(workspaceOrigin('http://localhost:5173/'), 'http://localhost:5173')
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
    assert.deepEqual(calls.at(-1), ['open', { url: `${defaultWorkspaceOrigin}${routes.reviews.path}` }])
    assert.deepEqual(await send({ type: 'open-reports', text: source }, contentSender), { ok: true })
    assert.deepEqual(calls.at(-1), ['open', { url: `${defaultWorkspaceOrigin}${routes.reports.path}` }])
  } finally { delete globalThis.chrome }
})

test('extension website handoffs point to the canonical scanner and reports routes', () => {
  const openedPaths = [routes.reviews.path, routes.reports.path]
  assert.deepEqual(openedPaths, ['/workspace/reviews', '/workspace/reports'])
  for (const path of openedPaths) assert.ok(Object.values(routes).some((route) => route.path === path), path)
})

test('source manifest keeps minimal MV3 permissions, no automatic injection, and only local opt-in sync', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'))
  const icons = {
    '16': 'icons/icon-16.png',
    '32': 'icons/icon-32.png',
    '48': 'icons/icon-48.png',
    '128': 'icons/icon-128.png',
  }
  assert.equal(manifest.manifest_version, 3)
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage'])
  assert.deepEqual(manifest.icons, icons)
  assert.deepEqual(manifest.background, { service_worker: 'worker.js' })
  assert.equal(manifest.action.default_popup, 'popup.html')
  assert.deepEqual(manifest.action.default_icon, icons)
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

  const zeroAmount = 'Pay a registration fee of ₹0.'
  assert.equal(extractDisplayDetails(zeroAmount, analyzeExtractedText(zeroAmount)).amount, null)
})

test('compact evidence snippets keep the exact UTF-16 highlight and trim long surrounding text', () => {
  const source = `${'Old context. '.repeat(60)}🌙 Pay a refundable registration fee of ₹2,500. Final note.`
  const analysis = analyzeExtractedText(source)
  const snippet = evidenceSnippet(source, analysis.evidence, 120)
  assert.ok(snippet.text.length <= 120)
  assert.equal(snippet.leadingEllipsis, true)
  assert.equal(source.slice(snippet.start + snippet.evidenceStart, snippet.start + snippet.evidenceEnd), analysis.evidence.text)
})

test('insights report wording signals and recognized domains without implying endorsement', () => {
  const listing = 'Software Engineer Intern. Requirements: Python and React. Remote role. Stipend ₹10,000.'
  const signals = calculateInsights(listing, 'payment demand', 'jobs.linkedin.com')
  assert.deepEqual(signals.map(({ id }) => id), ['payment-safety', 'source-recognition', 'listing-clarity', 'pressure-check'])
  assert.equal(signals[0].score, 0)
  assert.equal(signals[1].score, 100)
  assert.match(signals[1].detail, /not an endorsement/u)
  assert.equal(signals[2].score, 100)
  assert.equal(signals[3].score, 100)
  const recognizedDomains = [
    'linkedin.com', 'amazon.jobs', 'internshala.com', 'unstop.com', 'naukri.com', 'indeed.com',
    'greenhouse.io', 'lever.co', 'workday.com', 'wellfound.com',
  ]
  for (const domain of recognizedDomains) {
    assert.equal(calculateInsights(listing, 'no-fee statement', `jobs.${domain}`)[1].score, 100)
  }
  assert.equal(calculateInsights(listing, 'no-fee statement', 'careers.example.com')[1].score, 100)
  assert.equal(calculateInsights(listing, 'no-fee statement', 'notlinkedin.com')[1].score, 0)
  assert.equal(calculateInsights(listing, 'stipend offer', 'example.com')[0].score, 100)
  assert.equal(calculateInsights(listing, 'paid course', 'example.com')[0].score, 50)
  assert.equal(calculateInsights(listing, 'insufficient evidence', 'example.com')[0].score, 50)
  const pressure = calculateInsights('Urgent! Pay a registration fee via UPI on WhatsApp today.', 'payment demand', 'example.com')
  assert.equal(pressure[3].score, 15)
  assert.equal(calculateInsights('Urgent listing deadline today.', 'insufficient evidence', 'example.com')[3].score, 65)
  assert.equal(calculateInsights('Pay a joining fee via UPI.', 'payment demand', 'example.com')[3].score, 35)
})

test('zero-cost Premium trials do not count as compensation or payment-risk wording', () => {
  const promotion = 'Restart Premium for ₹0 · 1-month free trial.'
  const signals = calculateInsights(promotion, 'insufficient evidence', 'www.linkedin.com')
  assert.equal(signals[0].score, 50)
  assert.equal(signals[2].score, 0)
  assert.equal(signals[3].score, 100)

  const actualFee = 'Pay a refundable registration fee of ₹5000. Restart Premium for ₹0 · 1-month free trial.'
  assert.equal(calculateInsights(actualFee, 'payment demand', 'www.linkedin.com')[0].score, 0)
})

test('resume match compares listing keywords locally and returns category gaps and tailored suggestions', () => {
  const listing = 'Software Engineer Intern. Requirements: Python, React, SQL, Git, problem-solving and communication. Remote.'
  const result = analyzeResumeMatch(listing, 'Python, React, Git projects; strong communication skills.')
  assert.deepEqual(result.matchedSkills, ['Communication', 'Python', 'React', 'Git'])
  assert.deepEqual(result.missingSkills, ['Problem solving', 'SQL', 'Internship', 'Software engineering'])
  assert.equal(result.score, 50)
  assert.equal(result.categories.find(({ id }) => id === 'tools-stack').score, 75)
  assert.equal(result.suggestions.length, 5)
  assert.ok(result.suggestions[0].includes('Problem solving'))
  assert.ok(result.suggestions.slice(0, 4).every((suggestion) => suggestion.includes('If accurate')))

  const empty = analyzeResumeMatch('An unusual role with no supported keywords.', '')
  assert.equal(empty.score, 0)
  assert.deepEqual(empty.matchedSkills, [])
  assert.equal(empty.suggestions.length, 3)
})

test('resume file reader accepts text files and extracts text-based PDF operators with scanned-PDF fallback', async () => {
  assert.equal(await readResumeFile(new File(['Python and React'], 'resume.txt')), 'Python and React')
  assert.equal(await readResumeFile(new File(['SQL and Git'], 'resume.md')), 'SQL and Git')

  const uncompressed = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT (Hello \\(there\\)) Tj ET\nendstream\nendobj')
  assert.equal(await extractPdfText(uncompressed.buffer), 'Hello (there)')
  const unicodeHex = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT <FEFF0050007900740068006F006E> Tj ET\nendstream\nendobj')
  assert.equal(await extractPdfText(unicodeHex.buffer), 'Python')

  const compressed = deflateSync(Buffer.from('BT [(Python) 10 ( React)] TJ ET'))
  const pdf = Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`), compressed, Buffer.from('\nendstream\nendobj')])
  const exactPdfBytes = pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength)
  assert.equal(await extractPdfText(exactPdfBytes), 'Python React')
  await assert.rejects(readResumeFile(new File(['%PDF-1.4 no text'], 'scan.pdf')), /For scanned PDFs/u)
  await assert.rejects(readResumeFile(new File(['not a resume'], 'resume.docx')), /Choose a \.txt/u)
})
