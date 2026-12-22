import type { CampaignDraft, FeedbackDraft, FeedbackRecord, FeedbackReview, PrivateSource, ProfileDraft, PublicSource, ResearchAudit, ResearchDetail, ResearchDirectory, SourceConflict, SourceDraft, SubjectRef } from '../../../contracts/v1/research.ts'

export interface SourceProvider {
  // Capture is an editorial review step, not a network fetch. Output contains no HTML.
  capture(input: SourceDraft): Promise<Pick<PrivateSource, 'provenance' | 'reviewedAt'>>
}

export interface ResearchRepository {
  ready(): Promise<boolean>
  directory(search: string): Promise<ResearchDirectory>
  detail(subject: SubjectRef): Promise<ResearchDetail>
  sources(subject: SubjectRef): Promise<PrivateSource[]>
  saveCompany(actor: string, id: string, input: ProfileDraft): Promise<void>
  saveCampaign(actor: string, id: string, input: CampaignDraft): Promise<void>
  saveSource(actor: string, id: string, input: SourceDraft & Pick<PrivateSource, 'provenance' | 'reviewedAt'>): Promise<void>
  submitFeedback(owner: string, input: FeedbackDraft): Promise<FeedbackRecord>
  feedback(owner: string | null, after: string | null): Promise<{ items: FeedbackRecord[]; next: string | null }>
  reviewFeedback(actor: string, id: string, input: FeedbackReview): Promise<FeedbackRecord>
  audit(kind: 'company' | 'campaign' | 'source' | 'feedback', id: string): Promise<ResearchAudit[]>
}

export function domainConflicts(company: PublicSource[], campaign: PublicSource[] = []): SourceConflict[] {
  const official = company.filter((source) => source.interpretation === 'reviewed_source' && source.claim === 'official_domain' && source.domain)
  const domains = [...new Set(official.map((source) => source.domain!))]
  const result: SourceConflict[] = []
  if (domains.length > 1) result.push({ kind: 'official_sources_disagree', domains, sourceIds: official.map(({ id }) => id) })
  // Do not infer a mismatch if the official sources themselves disagree or the observed domain is absent.
  const observed = campaign.filter((source) => source.interpretation === 'reviewed_source' && source.claim === 'observed_recruiter_domain' && source.domain)
  const baseline = domains[0]
  if (domains.length === 1 && baseline) for (const source of observed) {
    const domain = source.domain!
    if (domain !== baseline && !domain.endsWith(`.${baseline}`)) result.push({ kind: 'recruiter_domain_differs', domains: [baseline, domain], sourceIds: [...official.map(({ id }) => id), source.id] })
  }
  return result
}

export function projectSource(source: PrivateSource): PublicSource {
  const { id, version, category, status, observedAt, reviewedAt, provenance } = source
  return { id, version, category, status, provenance, observedAt: category === 'community' ? observedAt.slice(0, 10) : observedAt, reviewedAt: category === 'community' ? null : reviewedAt,
    // Inaccessible URLs are not promoted as sources; private report identifiers/notes never cross this boundary.
    url: status === 'reviewed' ? source.url : null, claim: status === 'reviewed' ? source.claim : 'reference', domain: status === 'reviewed' ? source.domain : null,
    interpretation: status !== 'reviewed' ? 'unavailable' : category === 'community' ? 'allegation' : 'reviewed_source' }
}
