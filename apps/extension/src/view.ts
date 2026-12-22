import type { OpportunityAnalysis } from './analyzer-adapter.ts'

export type FindingTone = 'caution' | 'positive' | 'stipend' | 'course' | 'neutral'

export interface FindingMeta {
  readonly label: string
  readonly tone: FindingTone
  readonly summary: string
}

export interface DisplayDetails {
  readonly amount: string | null
  readonly purpose: string | null
  readonly method: string | null
}

export interface EvidenceSnippet {
  readonly text: string
  readonly start: number
  readonly end: number
  readonly evidenceStart: number | null
  readonly evidenceEnd: number | null
  readonly leadingEllipsis: boolean
  readonly trailingEllipsis: boolean
}

export const findingLabels: Record<OpportunityAnalysis['kind'], string> = {
  'payment demand': 'Payment demand',
  'no-fee statement': 'No-fee statement',
  'stipend offer': 'Stipend offer',
  'paid course': 'Paid course',
  'insufficient evidence': 'Insufficient evidence',
}

export const findingMeta: Record<OpportunityAnalysis['kind'], FindingMeta> = {
  'payment demand': {
    label: 'Payment demand',
    tone: 'caution',
    summary: 'Payment requested from applicant',
  },
  'no-fee statement': {
    label: 'No-fee statement',
    tone: 'positive',
    summary: 'States no fee is required',
  },
  'stipend offer': {
    label: 'Stipend offer',
    tone: 'stipend',
    summary: 'Compensation paid to intern',
  },
  'paid course': {
    label: 'Paid course',
    tone: 'course',
    summary: 'Paid training or workshop',
  },
  'insufficient evidence': {
    label: 'Insufficient evidence',
    tone: 'neutral',
    summary: 'No clear payment or fee rule matched',
  },
}

const explicitMoney = /(?:(?:₹|\$|£|€|(?:INR|USD|Rs\.?)\s*)\s*\p{Nd}+(?:,\p{Nd}+)*(?:\.\p{Nd}+)?|\p{Nd}+(?:,\p{Nd}+)*(?:\.\p{Nd}+)?\s*(?:INR|USD|rupees|रुपये))/iu
const explicitPurpose = /(?:(?:(?:non[ -]?)?refundable|nominal|one[ -]?time|small|initial|minimal)\s+){0,2}(?:(?:registration|joining|onboarding|application|processing|placement|recruitment|interview|security|training|internship)[ -]+(?:fees?|charges?|deposits?)|(?:रजिस्ट्रेशन|पंजीकरण|जॉइनिंग|आवेदन)\s+(?:फीस|शुल्क))|(?:monthly|weekly)?\s*stipend|(?:(?:optional|self-paced)\s+)?paid\s+(?:(?:online|training)\s+)?(?:courses?|workshops?)/iu
const explicitMethods = /\b(?:UPI|Google Pay|GPay|PhonePe|Paytm|BHIM|NEFT|IMPS|RTGS|bank transfer|wire transfer|PayPal|cryptocurrency|crypto|USDT|Bitcoin|gift cards?|QR code|debit card|credit card)\b/giu
const sentenceEnd = /[.!?।\r\n]+/gu

export function evidenceSnippet(source: string, evidence: OpportunityAnalysis['evidence'], maximumLength = 480): EvidenceSnippet {
  if (!evidence) {
    const end = Math.min(source.length, maximumLength)
    return { text: source.slice(0, end), start: 0, end, evidenceStart: null, evidenceEnd: null, leadingEllipsis: false, trailingEllipsis: end < source.length }
  }

  let start = 0
  for (const match of source.slice(0, evidence.start).matchAll(sentenceEnd)) start = match.index + match[0].length
  let end = source.length
  const suffix = source.slice(evidence.end)
  const firstEnd = sentenceEnd.exec(suffix)
  sentenceEnd.lastIndex = 0
  if (firstEnd) {
    end = evidence.end + firstEnd.index + firstEnd[0].length
    const remainder = source.slice(end)
    const secondEnd = sentenceEnd.exec(remainder)
    sentenceEnd.lastIndex = 0
    if (secondEnd && end - start + secondEnd.index + secondEnd[0].length <= maximumLength) {
      end += secondEnd.index + secondEnd[0].length
    }
  }

  const evidenceLength = evidence.end - evidence.start
  if (end - start > maximumLength && evidenceLength <= maximumLength) {
    const context = maximumLength - evidenceLength
    start = Math.max(start, evidence.start - Math.floor(context / 2))
    end = Math.min(end, start + maximumLength)
    if (end < evidence.end) {
      end = evidence.end
      start = Math.max(0, end - maximumLength)
    }
  }

  return {
    text: source.slice(start, end),
    start,
    end,
    evidenceStart: evidence.start - start,
    evidenceEnd: evidence.end - start,
    leadingEllipsis: start > 0,
    trailingEllipsis: end < source.length,
  }
}

/** Extract only values explicitly stated in the text; never invent missing fields. */
export function extractDisplayDetails(source: string, analysis: OpportunityAnalysis): DisplayDetails {
  const excerpt = analysis.evidence?.text ?? ''
  const statedAmount = excerpt.match(explicitMoney)?.[0].trim() ?? null
  const amountDigits = statedAmount?.replace(/^(?:₹|\$|£|€|INR|USD|Rs\.?)\s*/iu, '').replace(/[,\s]/gu, '') ?? ''
  const amount = analysis.kind === 'no-fee statement' || /^0+(?:\.0+)?$/u.test(amountDigits) ? null : statedAmount

  const purpose = excerpt.match(explicitPurpose)?.[0].trim() ?? null

  let method: string | null = null
  if (analysis.kind === 'payment demand' || analysis.kind === 'paid course' || analysis.kind === 'insufficient evidence') {
    const unique = new Map<string, string>()
    for (const match of source.matchAll(explicitMethods)) {
      const value = match[0].trim()
      const key = value.toLowerCase()
      if (!unique.has(key)) unique.set(key, value)
    }
    if (unique.size > 0) method = Array.from(unique.values()).join(', ')
  }

  return { amount, purpose, method }
}

export function element<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

export function ok(value: unknown): value is Record<string, unknown> & { ok: true } {
  return typeof value === 'object' && value !== null && 'ok' in value && value.ok === true
}

export function readAnalysis(response: unknown, source: string): OpportunityAnalysis | null {
  if (!ok(response) || typeof response.analysis !== 'object' || response.analysis === null) return null
  const analysis = response.analysis as Partial<OpportunityAnalysis>
  if (typeof analysis.kind !== 'string' || !Object.hasOwn(findingLabels, analysis.kind) || typeof analysis.explanation !== 'string') return null
  const evidence = analysis.evidence
  if (evidence === null && analysis.kind === 'insufficient evidence') return analysis as OpportunityAnalysis
  if (!evidence || !Number.isSafeInteger(evidence.start) || !Number.isSafeInteger(evidence.end) || evidence.start < 0 ||
    evidence.end <= evidence.start || evidence.end > source.length || evidence.text !== source.slice(evidence.start, evidence.end)) return null
  return analysis as OpportunityAnalysis
}

export function reportDraft(analysis: OpportunityAnalysis): string {
  const evidence = analysis.evidence ? `“${analysis.evidence.text}”` : 'No matching payment-related text.'
  return `Recruitment evidence — draft for manual review\n\nFinding: ${findingLabels[analysis.kind]}\nExact excerpt: ${evidence}\n\nWhat the text shows: ${analysis.explanation}\n\nOriginal source and date: [add after checking]\nWhat happened: [add a factual timeline]\nWhat is not yet verified: [add open questions]\n\nThis draft is not a company verdict or a submitted report.`
}
