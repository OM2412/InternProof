import type { Challenge, ModerationDecision, PublicCampaign, PublicSnapshot, ReportDetail, ReportPage, ReportRecord, ReportState, ReportSubmission } from '../../../contracts/v1/reports.ts'

export type QueueFilter = ReportState | 'challenged' | 'all'
export interface CommunityRepository {
  ready(): Promise<boolean>
  submit(owner: string, input: ReportSubmission): Promise<ReportRecord>
  page(owner: string | null, after: string | null, filter: QueueFilter): Promise<ReportPage>
  detail(owner: string | null, id: string): Promise<ReportDetail>
  challenge(owner: string, id: string, input: Challenge): Promise<ReportRecord>
  moderate(actor: string, id: string, decision: ModerationDecision): Promise<ReportRecord>
  catalog(): Promise<PublicCampaign[]>
  snapshot(from: string, to: string): Promise<PublicSnapshot>
  revisions(after: number | null): Promise<{ head: number; revisions: number[]; reset: boolean }>
}

const allowed: Record<ReportState, readonly ReportState[]> = {
  pending: ['under_review'], under_review: ['reviewed', 'rejected', 'corrected'],
  reviewed: ['under_review'], rejected: ['under_review'], corrected: ['under_review'],
}

export function canModerate(from: ReportState, to: ReportState): boolean { return allowed[from].includes(to) }
export function canChallenge(state: ReportState, kind: Challenge['kind']): boolean {
  return kind === 'appeal' ? ['rejected', 'reviewed', 'corrected'].includes(state) : state !== 'under_review'
}
