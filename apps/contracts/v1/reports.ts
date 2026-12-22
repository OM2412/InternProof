export const categories = ['payment_request', 'impersonation', 'personal_data_request', 'misleading_opportunity', 'other', 'campaign_correction'] as const
export type ReportCategory = typeof categories[number]
export const categoryLabels: Record<ReportCategory, string> = {
  payment_request: 'Payment request', impersonation: 'Possible impersonation', personal_data_request: 'Personal data request',
  misleading_opportunity: 'Misleading opportunity', other: 'Other concern', campaign_correction: 'Campaign correction request',
}
export const reportStates = ['pending', 'under_review', 'reviewed', 'rejected', 'corrected'] as const
export type ReportState = typeof reportStates[number]
export const reportLabels: Record<ReportState, string> = {
  pending: 'Pending', under_review: 'Under review', reviewed: 'Reviewed', rejected: 'Rejected', corrected: 'Corrected',
}
export interface ReportDraft {
  target: 'company' | 'campaign'
  label: string
  opportunityUrl: string | null
  category: ReportCategory
  description: string
  evidence: string | null
  publicCampaignId: string | null
}
export interface ReportSubmission { operationId: string; consent: true; report: ReportDraft }
export interface ReportRecord extends ReportDraft {
  id: string; state: ReportState; version: number; createdAt: string; updatedAt: string; evidenceReviewed: boolean; publishedCampaignId: string | null
}
export interface Challenge { kind: 'correction' | 'appeal'; description: string }
export interface ReportEvent { state: ReportState; at: string; action: 'submit' | 'moderate' | 'appeal' | 'correction'; note: string | null; publishedCampaignId: string | null; evidenceReviewed: boolean }
export interface ReportDetail { report: ReportRecord; history: ReportEvent[]; challengeOpen: boolean }
export interface ModerationDecision { version: number; state: ReportState; note: string; evidenceReviewed: boolean; publishCampaignId: string | null }
export interface PublicCampaign { id: string; label: string; attribution: 'unverified' | 'possible_impersonation' }
export interface ActivityCounts { reports: number; uniqueReporters: number; evidenceReviewed: number }
export interface CampaignActivity extends PublicCampaign, ActivityCounts { categories: CategoryActivity[]; trend: DailyActivity[] }
export interface CategoryActivity { category: ReportCategory; reports: number }
export interface DailyActivity { day: string; reports: number }
export interface PublicSnapshot { revision: number; from: string; to: string; totals: ActivityCounts; categories: CategoryActivity[]; trend: DailyActivity[]; campaigns: CampaignActivity[] }
export interface ReportPage { items: ReportRecord[]; next: string | null }