import { categories, reportStates } from './reports.ts'
import type { Challenge, ModerationDecision, ReportDraft, ReportSubmission } from './reports.ts'
import { isUuid, objectWithKeys } from './validation.ts'

export function reviewedText(value: unknown, max: number): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(value)) return false
  const inspected = value.normalize('NFKC')
  return !/\b(?:pass[\s-]?(?:word|code|phrase)s?|otps?|(?:verification|login|security|recovery|one[\s-]?time)\s+codes?|(?:secret|api|private)\s+keys?|bearer\s+\S+|[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})\b|पासवर्ड|ओटीपी|सत्यापन\s*कोड/iu.test(inspected) &&
    !/^[\t ]*[\p{Nd}](?:[\t -]*[\p{Nd}]){3,7}[\t ]*$/mu.test(inspected) &&
    !/(?:\b(?:authorization|(?:set-)?cookie)\s*:|https?:\/\/|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b)/iu.test(inspected)
}

function reportUrl(value: string): string | null {
  if (value.length > 1500 || !/^https?:\/\//iu.test(value) || /[\s\\]/u.test(value)) return null
  try {
    const url = new URL(value)
    const path = decodeURIComponent(url.pathname)
    if (url.username || url.password || url.search || url.hash || !reviewedText(path, 1500) ||
      /\/(?:private|account|session|auth|reset|invite|token|login)(?:\/|$)/iu.test(path)) return null
    return url.href
  } catch { return null }
}

export function reportDraft(value: unknown): ReportDraft | null {
  const input = objectWithKeys(value, ['target', 'label', 'opportunityUrl', 'category', 'description', 'evidence', 'publicCampaignId'])
  if (!input || (input.target !== 'company' && input.target !== 'campaign') || !reviewedText(input.label, 120) || /[\r\n\t]/u.test(input.label) ||
    !reviewedText(input.description, 1500) || input.description.trim().length < 12 || !(input.evidence === null || reviewedText(input.evidence, 800)) ||
    !(input.publicCampaignId === null || isUuid(input.publicCampaignId))) return null
  const category = categories.find((item) => item === input.category)
  if (!category || (category === 'campaign_correction' && (!input.publicCampaignId || input.target !== 'campaign'))) return null
  const opportunityUrl = typeof input.opportunityUrl === 'string' ? reportUrl(input.opportunityUrl) : null
  if (input.opportunityUrl !== null && !opportunityUrl) return null
  return { target: input.target, label: input.label.trim(), opportunityUrl, category, description: input.description.trim(), evidence: input.evidence, publicCampaignId: input.publicCampaignId }
}

export function submission(value: unknown): ReportSubmission | null {
  const input = objectWithKeys(value, ['operationId', 'consent', 'report'])
  if (!input || !isUuid(input.operationId) || input.consent !== true) return null
  const report = reportDraft(input.report)
  return report ? { operationId: input.operationId, consent: true, report } : null
}

export function challenge(value: unknown): Challenge | null {
  const input = objectWithKeys(value, ['kind', 'description'])
  return input && (input.kind === 'appeal' || input.kind === 'correction') && reviewedText(input.description, 1000) && input.description.trim().length >= 12
    ? { kind: input.kind, description: input.description.trim() } : null
}

export function moderation(value: unknown): ModerationDecision | null {
  const input = objectWithKeys(value, ['state', 'version', 'note', 'evidenceReviewed', 'publishCampaignId'])
  const state = reportStates.find((item) => item === input?.state)
  if (!input || !state || typeof input.version !== 'number' || !Number.isInteger(input.version) || input.version < 1 || input.version >= 2_147_483_647 ||
    !reviewedText(input.note, 1000) || typeof input.evidenceReviewed !== 'boolean' || !(input.publishCampaignId === null || isUuid(input.publishCampaignId)) ||
    ((input.publishCampaignId !== null || input.evidenceReviewed) && state !== 'reviewed' && state !== 'corrected')) return null
  return { state, version: input.version, note: input.note.trim(), evidenceReviewed: input.evidenceReviewed, publishCampaignId: input.publishCampaignId }
}

export function dayKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}