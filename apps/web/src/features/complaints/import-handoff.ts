import { maxEvidenceText, redactText } from './incident.ts'

// Same running tab only, no URL/history state, browser storage, token, account ID, or raw report.
let pending: { text: string; until: number } | undefined
let timer: ReturnType<typeof setTimeout> | undefined
export function stageReportExcerpt(excerpt: string, consent: boolean, now = Date.now()) {
  if (!consent || !excerpt.trim() || excerpt.length > maxEvidenceText) return false
  discardReportExcerpt()
  pending = { text: redactText(excerpt), until: now + 60_000 }
  timer = setTimeout(discardReportExcerpt,60_000)
  return true
}
export function takeReportExcerpt(now = Date.now()) {
  const item = pending
  discardReportExcerpt()
  return item && item.until > now ? item.text : undefined
}
export function discardReportExcerpt() { clearTimeout(timer); timer = undefined; pending = undefined }
