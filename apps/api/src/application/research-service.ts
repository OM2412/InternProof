import { campaignDraft, feedbackDraft, feedbackReview, profileDraft, sourceDraft, subjectRef } from '../../../contracts/v1/research-validation.ts'
import { isUuid } from '../../../contracts/v1/validation.ts'
import { ApiError } from './errors.ts'
import type { ResearchRepository, SourceProvider } from '../domain/research.ts'

function id(value: unknown) { if (!isUuid(value)) throw new ApiError('invalid'); return value }
function subject(type: unknown, key: unknown) {
  const result = subjectRef({ type, id: key })
  if (!result) throw new ApiError('invalid')
  return result
}
export function createResearchService(repo: ResearchRepository, provider: SourceProvider, canWrite: () => Promise<boolean>, now = Date.now) {
  return {
    async requireReady(write = false) {
      if (!await repo.ready().catch(() => false) || (write && !await canWrite().catch(() => false))) throw new ApiError('unavailable')
    },
    directory(search: unknown) {
      if (search !== undefined && (typeof search !== 'string' || search.length > 120 || /[\u0000-\u001f\ud800-\udfff]/u.test(search))) throw new ApiError('invalid')
      return repo.directory((search ?? '').trim().normalize('NFKC'))
    },
    detail: (type: unknown, key: unknown) => repo.detail(subject(type, key)),
    sources: (type: unknown, key: unknown) => repo.sources(subject(type, key)),
    saveCompany(actor: string, key: unknown, body: unknown) {
      const input = profileDraft(body)
      if (!input) throw new ApiError('invalid')
      return repo.saveCompany(actor, id(key), input)
    },
    saveCampaign(actor: string, key: unknown, body: unknown) {
      const input = campaignDraft(body)
      if (!input) throw new ApiError('invalid')
      return repo.saveCampaign(actor, id(key), input)
    },
    async saveSource(actor: string, key: unknown, body: unknown) {
      const input = sourceDraft(body)
      if (!input || Date.parse(input.observedAt) > now()) throw new ApiError('invalid')
      return repo.saveSource(actor, id(key), { ...input, ...await provider.capture(input) })
    },
    feedback: (owner: string | null, after: unknown) => repo.feedback(owner, after === undefined ? null : id(after)),
    submitFeedback(owner: string, body: unknown) {
      const input = feedbackDraft(body)
      if (!input) throw new ApiError('invalid')
      return repo.submitFeedback(owner, input)
    },
    reviewFeedback(actor: string, key: unknown, body: unknown) {
      const input = feedbackReview(body)
      if (!input) throw new ApiError('invalid')
      return repo.reviewFeedback(actor, id(key), input)
    },
    audit(kind: unknown, key: unknown) {
      if (kind !== 'company' && kind !== 'campaign' && kind !== 'source' && kind !== 'feedback') throw new ApiError('invalid')
      return repo.audit(kind, id(key))
    },
  }
}
