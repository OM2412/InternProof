import { Badge } from '../../shared/ui/feedback'
import { splitEvidence } from './analyzer-adapter'
import type { OpportunityAnalysis } from './analyzer-adapter'

const findingLabels: Record<OpportunityAnalysis['kind'], string> = {
  'payment demand': 'Payment demand',
  'no-fee statement': 'No-fee statement',
  'stipend offer': 'Stipend offer',
  'paid course': 'Paid course',
  'insufficient evidence': 'Insufficient evidence',
}

export function FindingBadge({ kind }: { kind: OpportunityAnalysis['kind'] }) {
  return <Badge tone={kind === 'payment demand' ? 'warning' : 'neutral'}>{findingLabels[kind]}</Badge>
}

export function ScanResult({ source, analysis }: { source: string; analysis: OpportunityAnalysis }) {
  const { before, highlight, after } = splitEvidence(source, analysis.evidence)
  return (
    <div className="workspace-stack">
      <div><FindingBadge kind={analysis.kind} /><p>{analysis.explanation}</p></div>
      {analysis.evidence
        ? <p className="muted">Highlighted evidence · UTF-16 offsets {analysis.evidence.start} to {analysis.evidence.end} (end exclusive)</p>
        : <p className="muted">There is no matching evidence span in this text.</p>}
      <div className="workspace-evidence" dir="auto">{before}{highlight && <mark>{highlight}</mark>}{after}</div>
    </div>
  )
}
