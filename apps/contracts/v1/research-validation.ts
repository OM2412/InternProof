import { reviewedText } from './report-validation.ts'
import { isUuid, objectWithKeys } from './validation.ts'
import { sourceCategories } from './research.ts'
import type { CampaignDraft, FeedbackDraft, FeedbackReview, ProfileDraft, SourceDraft, SubjectRef } from './research.ts'

const pathSecrets = /(?:^|\/)(?:account|api[-_]?key|auth|invite|login|password|private|reset|session|token)(?:[\/_=-]|$)/iu
export function referenceUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 1500 || !/^https:\/\//iu.test(value) || /[\s\\]/u.test(value)) return null
  try {
    const url = new URL(value)
    const path = decodeURIComponent(url.pathname)
    if (url.username || url.password || url.search || url.hash || url.port || !dnsName(url.hostname) ||
      !reviewedText(path, 1500) || pathSecrets.test(path) || /[?#\\]/u.test(path)) return null
    return url.href
  } catch { return null }
}

const dnsName = (host: string) => host.length <= 253 && !/\.(?:local|internal|localhost|test)$/u.test(host) &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/u.test(host)

export function canonicalDomain(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 253 || !/^[\p{L}\p{N}.\p{M}-]+$/u.test(value.trim())) return null
  try {
    const host = new URL(`https://${value.trim().replace(/\.$/u, '')}`).hostname.replace(/^www\./u, '')
    return dnsName(host) ? host : null
  } catch { return null }
}

export const normalizedName = (name: string) => name.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')
const safeLabel = (label: unknown): label is string => reviewedText(label, 120) && !/[\r\n\t]/u.test(label)
const version = (value: unknown, minimum = 0): value is number => typeof value === 'number' && Number.isInteger(value) && value >= minimum && value < 2_147_483_647

export function aliases(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 12 || !value.every(safeLabel)) return null
  const result = value.map((item) => item.trim())
  return new Set(result.map(normalizedName)).size === result.length ? result : null
}

export function profileDraft(value: unknown): ProfileDraft | null {
  const data = objectWithKeys(value, ['version', 'name', 'domain', 'aliases', 'careersUrl'])
  if (!data || !version(data.version) || !safeLabel(data.name)) return null
  const names = aliases(data.aliases)
  const domain = canonicalDomain(data.domain)
  const careersUrl = referenceUrl(data.careersUrl)
  if (!names || names.some((name) => normalizedName(name) === normalizedName(data.name as string)) ||
    (data.domain !== null && !domain) || (data.careersUrl !== null && (!careersUrl || !domain || !underDomain(new URL(careersUrl).hostname, domain)))) return null
  return { version: data.version, name: data.name.trim(), aliases: names, domain, careersUrl }
}
export function underDomain(host: string, domain: string) { return host === domain || host.endsWith(`.${domain}`) }

export function campaignDraft(value: unknown): CampaignDraft | null {
  const data = objectWithKeys(value, ['version', 'label', 'attribution', 'companyId', 'aliases'])
  const names = aliases(data?.aliases)
  if (!data || !names || !version(data.version) || !safeLabel(data.label) || (data.attribution !== 'unverified' && data.attribution !== 'possible_impersonation') || !(data.companyId === null || isUuid(data.companyId))) return null
  return { version: data.version, label: data.label.trim(), attribution: data.attribution, companyId: data.companyId, aliases: names }
}

export function subjectRef(value: unknown): SubjectRef | null {
  const data = objectWithKeys(value, ['type', 'id'])
  return data && (data.type === 'company' || data.type === 'campaign') && isUuid(data.id) ? { type: data.type, id: data.id } : null
}

export function sourceDraft(value: unknown): SourceDraft | null {
  const data = objectWithKeys(value, ['version', 'subject', 'category', 'url', 'observedAt', 'status', 'claim', 'domain', 'reportId', 'reviewNote'])
  if (!data || !version(data.version) || !reviewedText(data.reviewNote, 1000)) return null
  const subject = subjectRef(data.subject)
  const category = sourceCategories.find((item) => item === data.category)
  const { status, claim, observedAt, reportId } = data
  const url = referenceUrl(data.url)
  const domain = canonicalDomain(data.domain)
  if (!subject || !category || (status !== 'pending' && status !== 'reviewed' && status !== 'inaccessible' && status !== 'withdrawn') ||
    (claim !== 'reference' && claim !== 'official_domain' && claim !== 'observed_recruiter_domain') || typeof observedAt !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(observedAt) || !Number.isFinite(Date.parse(observedAt)) || new Date(observedAt).toISOString() !== observedAt) return null
  if (category === 'community' ? (subject.type !== 'campaign' || !isUuid(reportId) || data.url !== null || claim !== 'reference') : (!url || reportId !== null)) return null
  if ((claim === 'reference' && data.domain !== null) || (claim !== 'reference' && (!domain || status !== 'reviewed')) ||
    (claim === 'official_domain' && (subject.type !== 'company' || (category !== 'registry' && category !== 'careers') ||
      (category === 'careers' && !underDomain(new URL(url!).hostname, domain!)))) ||
    (claim === 'observed_recruiter_domain' && (subject.type !== 'campaign' || category !== 'advisory'))) return null
  return { version: data.version, subject, category, status, claim, domain, url, observedAt, reportId: reportId as string | null, reviewNote: data.reviewNote.trim() }
}

export function feedbackDraft(value: unknown): FeedbackDraft | null {
  const data = objectWithKeys(value, ['subject', 'kind', 'body', 'consent', 'operationId'])
  const subject = subjectRef(data?.subject)
  if (!data || !subject || (data.kind !== 'company_response' && data.kind !== 'correction') || !reviewedText(data.body, 1500) || data.body.trim().length < 12 || data.consent !== true || !isUuid(data.operationId)) return null
  return { subject, kind: data.kind, body: data.body.trim(), consent: true, operationId: data.operationId }
}

export function feedbackReview(value: unknown): FeedbackReview | null {
  const data = objectWithKeys(value, ['version', 'status', 'note'])
  if (!data || !version(data.version, 1) || (data.status !== 'accepted' && data.status !== 'rejected') || !reviewedText(data.note, 1000)) return null
  return { version: data.version, status: data.status, note: data.note.trim() }
}
