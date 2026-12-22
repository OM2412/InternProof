import { maximumTextLength, redactRecruitmentText } from './privacy.ts'
import type { ScanMode } from './protocol.ts'

const excluded = [
  'nav,header,footer,aside,[role="navigation"],[role="banner"],[role="contentinfo"],[role="complementary"]',
  'script,style,template,noscript,canvas,svg,iframe,frame,object,embed,video,audio',
  'form,input,textarea,select,option,button,label,[contenteditable],[role="textbox"],[role="combobox"]',
  '[hidden],[inert],[aria-hidden="true" i],[data-private],[data-sensitive],[data-internproof-preview]',
  'details:not([open]),dialog:not([open])',
].join(',')

const primaryContentSelectors = [
  '.jobs-description__content',
  '.jobs-search__job-details',
  '.job-details-jobs-unified-top-card__container--two-pane',
  'main',
  '[role="main"]',
  'article',
]

const blockDisplays = /^(?:block|list-item|flow-root|flex|grid|table|table-row|table-cell|table-caption)(?:$|\s)/u
const preservedWhitespace = /^(?:pre|pre-wrap|pre-line|break-spaces)$/u
const batchSize = 512
const maximumNodes = 18_000

type Extracted = { text: string; limited: boolean } | { unavailable: 'selection' | 'content' }

type Segment = { element: Element; preserve: boolean }

type WalkerEntry = { node: Node; container: Segment }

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

function pageContentRoot(document: Document, body: HTMLElement, view: Window): Element {
  for (const selector of primaryContentSelectors) {
    const candidate = document.querySelector(selector)
    if (candidate && !candidate.matches(excluded) && !hidden(view.getComputedStyle(candidate))) return candidate
  }
  return body
}

export async function extractRecruitmentText(document: Document, mode: ScanMode, signal: AbortSignal): Promise<Extracted> {
  signal.throwIfAborted()
  const { body, documentElement, defaultView: view } = document
  if (!body || !documentElement || !view || document.contentType !== 'text/html') return { unavailable: 'content' }
  const range = mode === 'selection' ? safeSelection(document) : null
  if (mode === 'selection' && !range) return { unavailable: 'selection' }
  if (body.matches(excluded) || documentElement.matches(excluded) || hidden(view.getComputedStyle(body)) ||
    hidden(view.getComputedStyle(documentElement))) return { unavailable: 'content' }

  const root = mode === 'page' ? pageContentRoot(document, body, view) : body
  const layout = document.createRange()
  const stack: WalkerEntry[] = root.firstChild ? [{ node: root.firstChild, container: { element: root, preserve: false } }] : []
  let text = ''
  let limited = false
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
      if (element.matches(excluded)) { boundary = true; continue }
      const style = view.getComputedStyle(element)
      if (hidden(style)) continue
      if (element.localName === 'br') { boundary = true; continue }
      if (node.firstChild) stack.push({
        node: node.firstChild,
        container: { element: blockDisplays.test(style.display) ? element : container.element, preserve: preservedWhitespace.test(style.whiteSpace) },
      })
    } else if (node.nodeType === 3) {
      layout.selectNodeContents(node)
      if (!Array.from(layout.getClientRects()).some(({ width, height }) => width > 0 && height > 0)) continue
      const raw = (node as Text).data
      const start = range && range.startContainer === node ? range.startOffset : 0
      const end = range && range.endContainer === node ? range.endOffset : raw.length
      const selected = raw.slice(start, Math.min(end, start + maximumTextLength + 1))
      if (range && (start > 0 || end < raw.length)) {
        // Inspect nearby wording within the same node only to prevent selecting a secret without its label.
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
  // A partial line can omit the context identifying a secret. Never analyze it.
  if (limited) text = text.slice(0, Math.max(0, text.lastIndexOf('\n') + 1))
  const redacted = redactRecruitmentText(text)
  if (redacted.length > maximumTextLength) return { unavailable: 'content' }
  return { text: redacted, limited }
}
