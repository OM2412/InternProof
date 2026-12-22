import { analyzeOpportunity } from '../../../src/analyze-opportunity.ts'
import type { OpportunityAnalysis } from '../../../src/analyze-opportunity.ts'

export type { OpportunityAnalysis }

export function analyzeExtractedText(text: string): OpportunityAnalysis {
  return analyzeOpportunity(text)
}

export function evidenceParts(text: string, evidence: OpportunityAnalysis['evidence']): [string, string, string] {
  return evidence ? [text.slice(0, evidence.start), text.slice(evidence.start, evidence.end), text.slice(evidence.end)] : [text, '', '']
}
