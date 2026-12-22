import { campaignDraft, feedbackDraft, feedbackReview, profileDraft, sourceDraft } from './research-validation.ts'
import type { CampaignDraft, FeedbackDraft, FeedbackRecord, FeedbackReview, PrivateSource, ProfileDraft, ResearchAudit, ResearchDetail, ResearchDirectory, SourceDraft, SubjectRef } from './research.ts'

type Request = <T>(path: string, options?: { method?: string; body?: object; signal?: AbortSignal }) => Promise<T>
export function researchRequests(request: Request, id: (input: string) => string, payload: <T extends object>(input: T | null) => T) {
  const base = '/research'
  const moderation = `${base}/moderation`
  const subject = (ref: SubjectRef) => `${ref.type}/${id(ref.id)}`
  const cursor = (after?: string) => after ? `?after=${id(after)}` : ''
  return {
    directory: (query: string, signal?: AbortSignal) => request<ResearchDirectory>(`${base}?q=${encodeURIComponent(query)}`, { signal }),
    detail: (ref: SubjectRef, signal?: AbortSignal) => request<ResearchDetail>(`${base}/profiles/${subject(ref)}`, { signal }),
    feedback: (moderator = false, after?: string) => request<{ items: FeedbackRecord[]; next: string | null }>(`${moderator ? moderation : base}/feedback${cursor(after)}`),
    submitFeedback: (input: FeedbackDraft) => request<FeedbackRecord>(`${base}/feedback`, { method: 'POST', body: payload(feedbackDraft(input)) }),
    reviewFeedback: (key: string, input: FeedbackReview) => request<FeedbackRecord>(`${moderation}/feedback/${id(key)}`, { method: 'PUT', body: payload(feedbackReview(input)) }),
    saveCompany: (key: string, input: ProfileDraft) => request<void>(`${moderation}/companies/${id(key)}`, { method: 'PUT', body: payload(profileDraft(input)) }),
    saveCampaign: (key: string, input: CampaignDraft) => request<void>(`${moderation}/campaigns/${id(key)}`, { method: 'PUT', body: payload(campaignDraft(input)) }),
    sources: (ref: SubjectRef) => request<PrivateSource[]>(`${moderation}/sources/${subject(ref)}`),
    saveSource: (key: string, input: SourceDraft) => request<void>(`${moderation}/sources/${id(key)}`, { method: 'PUT', body: payload(sourceDraft(input)) }),
    audit: (kind: 'company' | 'campaign' | 'source' | 'feedback', key: string) => request<ResearchAudit[]>(`${moderation}/history/${kind}/${id(key)}`),
  }
}
