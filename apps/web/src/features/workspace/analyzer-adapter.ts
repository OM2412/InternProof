import { analyzeOpportunity } from '../../../../../src/analyze-opportunity.ts'
import type { OpportunityAnalysis } from '../../../../../src/analyze-opportunity.ts'

export type { OpportunityAnalysis }

export function analyzePastedOpportunity(source: string): OpportunityAnalysis {
  // Analyze the exact string supplied by the editor, not a trimmed or normalized copy.
  return analyzeOpportunity(source)
}

export function splitEvidence(source: string, evidence: OpportunityAnalysis['evidence']) {
  if (!evidence) return { before: source, highlight: '', after: '' }
  return {
    before: source.slice(0, evidence.start),
    highlight: source.slice(evidence.start, evidence.end),
    after: source.slice(evidence.end),
  }
}
