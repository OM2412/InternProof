import { maximumTextLength, redactRecruitmentText } from './privacy.ts'
import type { ScanMode } from './protocol.ts'

const privateContent = [
  'script,style,template,noscript,canvas,svg,iframe,frame,object,embed,video,audio',
  'form,input,textarea,select,option,button,label,[contenteditable],[role="textbox"],[role="combobox"]',
  '[hidden],[inert],[aria-hidden="true" i],[data-private],[data-sensitive],[data-internproof-preview]',
  'details:not([open]),dialog:not([open])',
].join(',')

const genericChrome = [
  'nav,header,footer,aside,[role="navigation"],[role="banner"],[role="contentinfo"],[role="complementary"]',
  '[aria-label*="advertisement" i],[class*="sponsored" i],[class*="promo" i],[class*="upsell" i],[id*="ad-" i]',
].join(',')

const promotionBlocks = [
  '.artdeco-card',
  '.jobs-premium-applicant-insights',
  '.job-details-how-you-match-card',
  '.premium-upsell-link',
  '[class*="premium" i]',
  '[class*="upsell" i]',
  '[data-test-id*="upsell" i]',
  '[data-ad-banner]',
  '.ad-banner-container',
  '.ads-container',
].join(',')

const linkedInChrome = [
  '.scaffold-layout__list',
  '.jobs-search-results-list',
  '.jobs-search-two-pane__results',
  '.jobs-similar-jobs',
  'aside',
  '[data-ad-banner]',
  '.ad-banner-container',
  '.ads-container',
].join(',')

const linkedInHeaderChrome = [
  '[class*="company-followers" i]',
  '[class*="follower" i]',
  '[class*="about-company" i]',
  '.jobs-company__box',
].join(',')

const genericExclusions = [privateContent, genericChrome, promotionBlocks].join(',')
const selectionExclusions = [privateContent, genericChrome].join(',')
const platformNoise = /job search faster with premium|restart premium|try premium|reactivate premium|1-month free trial|7 days before your trial ends|millions of other members use premium|easy apply|promoted by|show more jobs/iu
const companyFollowerWidget = /about the company[\s\S]{0,100}\b(?:followers?|employees?)\b|\b(?:followers?|employees?)[\s\S]{0,100}about the company/iu
const listingContent = /\b(?:about the job|job description|walk[ -]in|responsibilities|qualifications|internships?|hiring drive|job requirements)\b/iu
const inlinePromotionPatterns = [
  /job search faster with premium[^.!?\n]*/giu,
  /(?:restart|try|reactivate)\s+premium[^.!?\n]*/giu,
  /1-month free trial/giu,
  /7 days before your trial ends/giu,
  /millions of other members use premium/giu,
  /easy apply/giu,
  /promoted by/giu,
  /show more jobs/giu,
]
const blockDisplays = /^(?:block|list-item|flow-root|flex|grid|table|table-row|table-cell|table-caption)(?:$|\s)/u
const preservedWhitespace = /^(?:pre|pre-wrap|pre-line|break-spaces)$/u
const batchSize = 512
const maximumNodes = 18_000
const activeLinkedInPanes = ['.jobs-search__job-details--container', '.scaffold-layout__detail']
const linkedInHeaders = [
  '.job-details-jobs-unified-top-card__container--two-pane',
  '.jobs-unified-top-card',
  '.top-card-layout__entity-info',
  'h1',
]
const linkedInDescriptions = [
  '#job-details',
  '.jobs-description__content',
  '.jobs-description-content__text',
  '.show-more-less-html__markup',
]

type ExtractedText = {
  text: string
  limited: boolean
  scopeLabel?: string
  filteredCount?: number
  targetElement?: Element | null
}
type Extracted = ExtractedText | { unavailable: 'selection' | 'content' }

type Segment = { element: Element; preserve: boolean }
type WalkerEntry = { node: Node; container: Segment }
type ScopePart = { element: Element; role: 'header' | 'description' | 'listing' }
type PlatformScope = {
  label: string
  target: Element
  parts: ScopePart[]
  exclusions: string
  headerExclusions?: string
}
type CloneState = {
  view: Window
  range: Range
  sourceStyles: WeakMap<Element, CSSStyleDeclaration>
  filteredCount: number
  signal: AbortSignal
  count: number
  limited: boolean
}

function hidden(style: CSSStyleDeclaration): boolean {
  return style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' ||
    style.opacity === '0' || style.contentVisibility === 'hidden' ||
    /^rect\(0(?:px)?[ ,]+0(?:px)?[ ,]+0(?:px)?[ ,]+0(?:px)?\)$/u.test(style.clip) ||
    /^inset\((?:50|100)%(?:\s|\))/u.test(style.clipPath) || /opacity\(0(?:%|\.0+)?\)/u.test(style.filter)
}

async function yieldToPage() {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  if (scheduler?.yield) await scheduler.yield()
  else await new Promise<void>((resume) => setTimeout(resume, 0))
}

function safeSelection(document: Document): Range | null {
  const selection = document.getSelection()
  return selection?.rangeCount === 1 && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null
}

function firstMatch(root: Document | Element, selectors: readonly string[]): Element | null {
  for (const selector of selectors) {
    if (root.nodeType === 1 && (root as Element).matches(selector)) return root as Element
    const match = root.querySelector(selector)
    if (match) return match
  }
  return null
}

function matchesHost(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`)
}

function platformScope(document: Document, hostname: string): PlatformScope | null {
  if (matchesHost(hostname, 'linkedin.com')) {
    const pane = firstMatch(document, activeLinkedInPanes)
    const root = pane ?? document
    const header = firstMatch(root, linkedInHeaders)
    const description = firstMatch(root, linkedInDescriptions)
    const parts: ScopePart[] = []
    if (header) parts.push({ element: header, role: 'header' })
    if (description && description !== header) parts.push({ element: description, role: 'description' })
    if (!parts.length && pane) parts.push({ element: pane, role: 'listing' })
    if (!parts.length) return null
    return {
      label: 'Active LinkedIn job listing (sidebars & promotions filtered)',
      target: pane ?? description ?? header!,
      parts,
      exclusions: [privateContent, genericChrome, linkedInChrome, promotionBlocks].join(','),
      headerExclusions: linkedInHeaderChrome,
    }
  }

  const hosts: ReadonlyArray<{
    domain: string
    label: string
    containers: readonly string[]
    headers: readonly string[]
    descriptions: readonly string[]
    exclusions?: string
    containerOptional?: boolean
  }> = [
    {
      domain: 'internshala.com',
      label: 'Active Internshala opportunity (sidebars & promotions filtered)',
      containers: ['.detail_view'],
      headers: ['.internship_meta', 'h1'],
      descriptions: ['.internship_details', '.text-container'],
      exclusions: '[class*="similar" i],[class*="sidebar" i],[class*="promo" i]',
      containerOptional: true,
    },
    {
      domain: 'naukri.com',
      label: 'Active Naukri job listing (sidebars & promotions filtered)',
      containers: ['[class*="styles_job-header"]', '[class*="styles_JDC__dang-inner-html"]', '.job-desc'],
      headers: ['[class*="styles_job-header"]', 'h1'],
      descriptions: ['[class*="styles_JDC__dang-inner-html"]', '.job-desc'],
      exclusions: '[class*="similar" i],[class*="sidebar" i],[class*="recommendation" i]',
      containerOptional: true,
    },
    {
      domain: 'indeed.com',
      label: 'Active Indeed job listing (sidebars & promotions filtered)',
      containers: ['#jobDescriptionText', '.jobsearch-JobInfoHeader-title-container'],
      headers: ['.jobsearch-JobInfoHeader-title-container', 'h1'],
      descriptions: ['#jobDescriptionText'],
      exclusions: '#mosaic-provider-jobcards,[class*="similar" i],[class*="recommendation" i]',
      containerOptional: true,
    },
    {
      domain: 'unstop.com',
      label: 'Active Unstop opportunity (sidebars & promotions filtered)',
      containers: ['[data-testid*="opportunity-detail" i]', '[class*="opportunity-detail" i]', '[class*="opportunityDetails" i]'],
      headers: ['h1'],
      descriptions: ['[data-testid*="description" i]', '[class*="description" i]'],
      exclusions: '[class*="similar" i],[class*="recommendation" i],[class*="sidebar" i]',
    },
    {
      domain: 'wellfound.com',
      label: 'Active Wellfound job listing (sidebars & promotions filtered)',
      containers: ['[data-test*="job-details" i]', '[class*="job-details-container" i]', '[class*="jobDescription" i]'],
      headers: ['h1'],
      descriptions: ['[data-test*="job-description" i]', '[class*="job-description" i]', '[class*="jobDescription" i]'],
      exclusions: '[class*="similar" i],[class*="recommendation" i],[class*="sidebar" i]',
    },
    {
      domain: 'glassdoor.com',
      label: 'Active Glassdoor job listing (sidebars & promotions filtered)',
      containers: ['[class*="JobDetails_jobDetailsContainer" i]', '#JobDescriptionContainer', '[data-test="jobDescription"]'],
      headers: ['h1', '[data-test="jobTitle"]'],
      descriptions: ['#JobDescriptionContainer', '[class*="JobDescription" i]', '.jobDescriptionContent'],
      exclusions: '[class*="similar" i],[class*="recommendation" i],[class*="sidebar" i]',
    },
  ]

  const config = hosts.find(({ domain }) => matchesHost(hostname, domain))
  if (!config) return null
  const container = firstMatch(document, config.containers)
  if (!container && !config.containerOptional) return null
  const root = container ?? document
  const header = firstMatch(root, config.headers) ?? (container ? firstMatch(document, config.headers) : null)
  const description = firstMatch(root, config.descriptions) ?? (container ? firstMatch(document, config.descriptions) : null)
  const parts: ScopePart[] = []
  if (header) parts.push({ element: header, role: 'header' })
  if (description && description !== header) parts.push({ element: description, role: 'description' })
  if (!parts.length && container) parts.push({ element: container, role: 'listing' })
  const target = container ?? description ?? header
  if (!target || !parts.length) return null
  return {
    label: config.label,
    target,
    parts,
    exclusions: [privateContent, genericChrome, config.exclusions ?? '', promotionBlocks].filter(Boolean).join(','),
  }
}

function cloneVisibleShallow(node: Node, exclusions: string, state: CloneState, isRoot = false): Node | null {
  if (node.nodeType === 3) {
    state.range.selectNodeContents(node)
    if (!Array.from(state.range.getClientRects()).some(({ width, height }) => width > 0 && height > 0)) return null
    return node.cloneNode(false)
  }
  if (node.nodeType !== 1) return null
  const element = node as Element
  const style = state.view.getComputedStyle(element)
  if (hidden(style) || (!isRoot && element.matches(exclusions))) {
    state.filteredCount += 1
    return null
  }
  const clone = element.cloneNode(false) as Element
  state.sourceStyles.set(clone, style)
  return clone
}

async function cloneVisibleNode(node: Node, exclusions: string, state: CloneState, isRoot = false): Promise<Node | null> {
  async function countNode(): Promise<boolean> {
    if (++state.count > maximumNodes) {
      state.limited = true
      return false
    }
    if (state.count % batchSize === 0) await yieldToPage()
    state.signal.throwIfAborted()
    return true
  }
  if (!await countNode()) return null
  const root = cloneVisibleShallow(node, exclusions, state, isRoot)
  if (!root || root.nodeType !== 1) return root
  const stack: Array<{ clone: Element; next: Node | null }> = [{
    clone: root as Element,
    next: (node as Element).firstChild,
  }]
  while (stack.length) {
    const frame = stack[stack.length - 1]!
    const child = frame.next
    if (!child) {
      stack.pop()
      continue
    }
    frame.next = child.nextSibling
    if (!await countNode()) break
    const copied = cloneVisibleShallow(child, exclusions, state)
    if (!copied) continue
    frame.clone.appendChild(copied)
    if (child.nodeType === 1 && child.firstChild) {
      stack.push({ clone: copied as Element, next: child.firstChild })
    }
  }
  return root
}

function removePromotionalText(root: Element, state: CloneState, headerOnly = false): void {
  const candidates = Array.from(root.querySelectorAll('p,li,div,section,article,span,a')).reverse()
  for (const candidate of candidates) {
    const content = (candidate.textContent ?? '').replace(/\s+/gu, ' ').trim()
    const listingText = listingContent.test(content)
    if (content.length <= 280 && !listingText && (platformNoise.test(content) || (headerOnly && companyFollowerWidget.test(content)))) {
      candidate.remove()
      state.filteredCount += 1
    }
  }
}

async function cloneScope(document: Document, scope: PlatformScope, view: Window, signal: AbortSignal): Promise<{
  root: Element
  sourceStyles: WeakMap<Element, CSSStyleDeclaration>
  filteredCount: number
  limited: boolean
}> {
  const root = document.createElement('div')
  const state: CloneState = {
    view,
    range: document.createRange(),
    sourceStyles: new WeakMap(),
    filteredCount: 0,
    signal,
    count: 0,
    limited: false,
  }
  for (const part of scope.parts) {
    const exclusions = part.role === 'header' && scope.headerExclusions
      ? `${scope.exclusions},${scope.headerExclusions}`
      : scope.exclusions
    const clone = await cloneVisibleNode(part.element, exclusions, state, true)
    if (!clone) continue
    const wrapper = document.createElement('div')
    wrapper.appendChild(clone)
    removePromotionalText(wrapper, state, part.role === 'header' && Boolean(scope.headerExclusions))
    root.appendChild(wrapper)
  }
  return { root, sourceStyles: state.sourceStyles, filteredCount: state.filteredCount, limited: state.limited }
}

function genericRoot(document: Document, body: HTMLElement, view: Window, exclusions: string): Element {
  for (const selector of ['.jobs-description__content', '.jobs-search__job-details', '.job-details-jobs-unified-top-card__container--two-pane', 'main', '[role="main"]', 'article']) {
    const candidate = document.querySelector(selector)
    if (candidate && !candidate.matches(exclusions) && !hidden(view.getComputedStyle(candidate))) return candidate
  }
  return body
}

function platformFallbackExclusions(hostname: string): string {
  if (matchesHost(hostname, 'linkedin.com')) return [genericExclusions, linkedInChrome].join(',')
  if (matchesHost(hostname, 'internshala.com')) return [genericExclusions, '[class*="similar" i],[class*="sidebar" i]'].join(',')
  if (matchesHost(hostname, 'naukri.com') || matchesHost(hostname, 'indeed.com') ||
    matchesHost(hostname, 'unstop.com') || matchesHost(hostname, 'wellfound.com') || matchesHost(hostname, 'glassdoor.com')) {
    return [genericExclusions, '[class*="similar" i],[class*="recommendation" i],[class*="sidebar" i],#mosaic-provider-jobcards'].join(',')
  }
  return genericExclusions
}

function removeInlinePromotionText(raw: string): string {
  let value = raw
  for (const pattern of inlinePromotionPatterns) value = value.replace(pattern, ' ')
  const zeroAmounts = /(?:₹|\$|£|€|Rs\.?)\s*0+(?:\.0+)?/giu
  value = value.replace(zeroAmounts, (match, offset: number) => {
    const context = raw.slice(Math.max(0, offset - 100), Math.min(raw.length, offset + match.length + 100))
    return /premium|free trial|trial ends/iu.test(context) ? ' ' : match
  })
  return value
}

export async function extractRecruitmentText(document: Document, mode: ScanMode, signal: AbortSignal): Promise<Extracted> {
  signal.throwIfAborted()
  const { body, documentElement, defaultView: view } = document
  if (!body || !documentElement || !view || document.contentType !== 'text/html') return { unavailable: 'content' }
  const range = mode === 'selection' ? safeSelection(document) : null
  if (mode === 'selection' && !range) return { unavailable: 'selection' }
  if (body.matches(privateContent) || documentElement.matches(privateContent) ||
    hidden(view.getComputedStyle(body)) || hidden(view.getComputedStyle(documentElement))) return { unavailable: 'content' }

  const scope = mode === 'page' ? platformScope(document, document.location.hostname.toLowerCase().replace(/\.$/u, '')) : null
  let root: Element
  let sourceStyles: WeakMap<Element, CSSStyleDeclaration> | null = null
  let cloneLimited = false
  let metadata: Pick<ExtractedText, 'scopeLabel' | 'filteredCount' | 'targetElement'> = {}
  if (scope) {
    const cloned = await cloneScope(document, scope, view, signal)
    root = cloned.root
    sourceStyles = cloned.sourceStyles
    cloneLimited = cloned.limited
    metadata = {
      scopeLabel: scope.label,
      filteredCount: cloned.filteredCount,
      targetElement: scope.target,
    }
  } else if (mode === 'page') {
    const hostname = document.location.hostname.toLowerCase().replace(/\.$/u, '')
    const exclusions = platformFallbackExclusions(hostname)
    const pageRoot = genericRoot(document, body, view, exclusions)
    const state: CloneState = {
      view,
      range: document.createRange(),
      sourceStyles: new WeakMap(),
      filteredCount: 0,
      signal,
      count: 0,
      limited: false,
    }
    const clone = await cloneVisibleNode(pageRoot, exclusions, state, true)
    if (!clone || clone.nodeType !== 1) return { unavailable: 'content' }
    root = clone as Element
    sourceStyles = state.sourceStyles
    cloneLimited = state.limited
  } else {
    root = body
  }

  const layout = mode === 'selection' ? document.createRange() : null
  const stack: WalkerEntry[] = root.firstChild ? [{ node: root.firstChild, container: { element: root, preserve: false } }] : []
  let text = ''
  let limited = cloneLimited
  let count = 0
  let previousBlock: Element | undefined
  let boundary = false
  while (stack.length) {
    if (++count > maximumNodes) { limited = true; break }
    if (count % batchSize === 0) { await yieldToPage(); signal.throwIfAborted() }
    const { node, container } = stack.pop()!
    if (node.nextSibling) stack.push({ node: node.nextSibling, container })
    if (range && !range.intersectsNode(node)) continue
    if (node.nodeType === 1) {
      const element = node as Element
      if (mode === 'selection' && element.matches(selectionExclusions)) { boundary = true; continue }
      const style = sourceStyles?.get(element) ?? view.getComputedStyle(element)
      if (hidden(style)) continue
      if (element.localName === 'br') { boundary = true; continue }
      if (node.firstChild) stack.push({
        node: node.firstChild,
        container: { element: blockDisplays.test(style.display) ? element : container.element, preserve: preservedWhitespace.test(style.whiteSpace) },
      })
    } else if (node.nodeType === 3) {
      if (layout) {
        layout.selectNodeContents(node)
        if (!Array.from(layout.getClientRects()).some(({ width, height }) => width > 0 && height > 0)) continue
      }
      const raw = mode === 'page' ? removeInlinePromotionText((node as Text).data) : (node as Text).data
      const start = range && range.startContainer === node ? range.startOffset : 0
      const end = range && range.endContainer === node ? range.endOffset : raw.length
      const selected = raw.slice(start, Math.min(end, start + maximumTextLength + 1))
      if (range && (start > 0 || end < raw.length)) {
        const context = raw.slice(Math.max(0, start - 120), Math.min(raw.length, start + maximumTextLength + 120, end + 120))
        if (redactRecruitmentText(context) !== context) { boundary = true; continue }
      }
      const value = container.preserve ? selected : selected.replace(/[\t\n\f\r ]+/gu, ' ')
      if (!value || (!container.preserve && !value.trim() && (!text || previousBlock !== container.element || boundary))) continue
      const separator = text && (boundary || (previousBlock && previousBlock !== container.element)) ? '\n' : ''
      if (end - start > selected.length || text.length + separator.length + value.length > maximumTextLength) {
        text += (separator + value).slice(0, maximumTextLength - text.length)
        limited = true
        break
      }
      text += separator + value
      previousBlock = container.element
      boundary = false
    }
  }
  signal.throwIfAborted()
  if (limited) text = text.slice(0, Math.max(0, text.lastIndexOf('\n') + 1))
  const redacted = redactRecruitmentText(text)
  if (redacted.length > maximumTextLength) return { unavailable: 'content' }
  return { text: redacted, limited, ...metadata }
}
