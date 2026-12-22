import type { OpportunityAnalysis } from './analyzer-adapter.ts'

export const findingLabels: Record<OpportunityAnalysis['kind'], string> = {
  'payment demand': 'Payment demand', 'no-fee statement': 'No-fee statement', 'stipend offer': 'Stipend offer',
  'paid course': 'Paid course', 'insufficient evidence': 'Insufficient evidence',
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
