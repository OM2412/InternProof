import type { PublicCampaign } from './reports.ts'

export const sourceCategories = ['registry', 'careers', 'advisory', 'community'] as const
export type SourceCategory = typeof sourceCategories[number]
export const sourceLabels: Record<SourceCategory, string> = { registry: 'Official registry', careers: 'Official careers page', advisory: 'Public advisory', community: 'Moderated community report' }
export type SubjectType = 'company' | 'campaign'
export type SourceStatus = 'pending' | 'reviewed' | 'inaccessible' | 'withdrawn'
export type Claim = 'reference' | 'official_domain' | 'observed_recruiter_domain'
export interface SubjectRef { type: SubjectType; id: string }
export interface ProfileDraft { version: number; name: string; domain: string | null; aliases: string[]; careersUrl: string | null }
export interface CompanyProfile extends ProfileDraft { id: string; verification: 'unverified' | 'source_supported' | 'conflicting_sources' }
export interface CampaignDraft { version: number; label: string; attribution: PublicCampaign['attribution']; companyId: string | null; aliases: string[] }
export interface CampaignProfile extends PublicCampaign { company: { id: string; name: string; domain: string | null } | null; version: number; aliases: string[] }
export interface SourceDraft {
  version: number; subject: SubjectRef; category: SourceCategory; url: string | null; observedAt: string; status: SourceStatus;
  claim: Claim; domain: string | null; reportId: string | null; reviewNote: string;
}
export interface PublicSource extends Omit<SourceDraft, 'reportId' | 'reviewNote' | 'subject'> {
  id: string; provenance: 'manual_url_review' | 'moderated_community'; interpretation: 'reviewed_source' | 'allegation' | 'unavailable'; reviewedAt: string | null;
}
export interface PrivateSource extends SourceDraft { id: string; provenance: PublicSource['provenance']; reviewedAt: string | null }
export interface SourceConflict { kind: 'official_sources_disagree' | 'recruiter_domain_differs'; domains: string[]; sourceIds: string[] }
export interface ResearchDetail { company?: CompanyProfile; campaign?: CampaignProfile; campaigns: CampaignProfile[]; sources: PublicSource[]; conflicts: SourceConflict[] }
export interface ResearchDirectory { companies: CompanyProfile[]; campaigns: CampaignProfile[]; limited: boolean }
export interface FeedbackDraft { subject: SubjectRef; kind: 'company_response' | 'correction'; body: string; consent: true; operationId: string }
export interface FeedbackRecord extends FeedbackDraft { id: string; version: number; status: 'pending' | 'accepted' | 'rejected'; note: string | null; createdAt: string }
export interface FeedbackReview { version: number; status: 'accepted' | 'rejected'; note: string }
export interface ResearchAudit { version: number; at: string; actor: string | null; record: unknown }
