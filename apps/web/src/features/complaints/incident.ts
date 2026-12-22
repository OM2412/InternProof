export const categories = ['recruitment_fee', 'impersonation', 'payment_instructions', 'other'] as const
export type IncidentCategory = typeof categories[number]
export type Language = 'en' | 'hi'
export type EvidenceOrigin = 'manual' | 'scan' | 'community' | 'file'
export type Authority = 'cybercrime' | 'suspect' | 'consumer'
export type Entry = { id: string; date: string; detail: string }
export type Evidence = { id: string; origin: EvidenceOrigin; text: string; reviewed: boolean }
export type Reference = { authority: Authority; value: string; date: string }
export type Incident = {
  id: string; version: number; category: IncidentCategory; narrative: string; entries: Entry[]; evidence: Evidence[];
  reference: Reference | null; updatedAt: number;
}
export const expiryMs = 30 * 24 * 60 * 60 * 1000
export const maxEvidence = 10
export const maxEvidenceText = 12_000
export const maxIncidents = 25
export const categoryLabels: Record<IncidentCategory, [string, string]> = {
  recruitment_fee: ['Recruitment fee', 'भर्ती शुल्क'], impersonation: ['Suspected impersonation', 'संदिग्ध प्रतिरूपण'],
  payment_instructions: ['Suspicious payment instructions', 'संदिग्ध भुगतान निर्देश'], other: ['Other recruitment concern', 'भर्ती से जुड़ी अन्य चिंता'],
}

const secretWords = /\b(?:passwords?|passcodes?|passphrases?|one[- ]time (?:password|code)|verification code|otps?|(?:card|account|aadhaar) (?:no\.?|number)|cvv|cvc|(?:upi|atm|card) pin|bearer\s+\S+)\b|\b(?:authorization|(?:set-)?cookie)\s*:|पासवर्ड|ओटीपी|सत्यापन कोड/iu
const digits = /(?<!\p{Nd})\p{Nd}(?:[ \t-]*\p{Nd}){11,18}(?![ \t-]*\p{Nd})/gu
const token = /\b[\w-]{12,}\.[\w-]{12,}\.[\w-]{12,}\b/gu
const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu
const codeLine = /^\s*\p{Nd}(?:[ \t-]*\p{Nd}){3,7}\s*$/u
const marker = '[redacted]'

/** Conservative aid, not a guarantee. The user's final review is required. */
export function redactText(input: string): string {
  // Also detect compatibility characters without changing the spelling of retained text.
  let continuation = false
  return input.split(/(\r\n|\r|\n)/u).map((line, index) => {
    if (index % 2 || !line.trim()) return line
    const normalized = line.normalize('NFKC')
    const labelled = secretWords.test(normalized)
    const remove = labelled || continuation || codeLine.test(normalized)
    continuation = labelled && /[:：=]\s*$/u.test(normalized)
    if (remove) return marker
    if (normalized !== line && normalized.replace(digits, marker).replace(token, marker).replace(email, marker) !== normalized) return marker
    return line.replace(digits, marker).replace(token, marker).replace(email, marker)
  }).join('')
}

export function day(value: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/u.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

export function reference(authority: Authority, value: string, date: string): Reference | null {
  const trimmed = value.trim()
  // References entered by the user are explicitly unverified. Do not infer authority status from format.
  if (!['cybercrime', 'suspect', 'consumer'].includes(authority) || !/^[\p{L}\p{N}][\p{L}\p{N}/_-]{2,59}$/u.test(trimmed) || !day(date)) return null
  return { authority, value: trimmed, date }
}

export function chronological(entries: Entry[]) {
  return [...entries].sort((a, b) => a.date.localeCompare(b.date))
}

export function privateText(value: string, max: number) {
  return value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(value) && redactText(value) === value
}

export function ready(incident: Incident) {
  return categories.includes(incident.category) && incident.narrative.trim().length >= 12 && privateText(incident.narrative, 4000) &&
    incident.entries.length >= 1 && incident.entries.length <= 20 && incident.entries.every((entry) => day(entry.date) && !!entry.detail.trim() && privateText(entry.detail, 1000)) &&
    incident.evidence.length <= maxEvidence && incident.evidence.every((evidence) => ['manual','scan','community','file'].includes(evidence.origin) && evidence.reviewed && !!evidence.text.trim() && privateText(evidence.text,maxEvidenceText)) &&
    (!incident.reference || !!reference(incident.reference.authority, incident.reference.value, incident.reference.date))
}

export const newIncident = (): Incident => ({ id: crypto.randomUUID(), version: 0, category: 'recruitment_fee', narrative: '', entries: [], evidence: [], reference: null, updatedAt: 0 })

export function complaintText(incident: Incident, language: Language = 'en'): string {
  if (!ready(incident)) throw new Error('Review and redact the draft before export.')
  const hi = language === 'hi'
  return [hi ? 'शिकायत का मसौदा — भेजा नहीं गया' : 'Complaint draft — not submitted',
    `${hi ? 'श्रेणी' : 'Category'}: ${categoryLabels[incident.category][hi ? 1 : 0]}`,
    hi ? 'नीचे दिए गए तथ्य उपयोगकर्ता ने बताए हैं। ये स्वतंत्र रूप से सत्यापित नहीं हैं।' : 'The following account was supplied by the user. It has not been independently verified.',
    incident.narrative, hi ? 'घटनाक्रम (तारीख के अनुसार)' : 'Timeline (by date)', ...chronological(incident.entries).map((entry) => `${entry.date}: ${entry.detail}`),
    hi ? 'समीक्षा किए गए संलग्न अंश (यदि उपलब्ध हों)' : 'Reviewed supporting excerpts (if available)',
    ...incident.evidence.map((item, index) => `[${index + 1}] ${item.origin}: ${item.text}`),
    hi ? 'निवेदन: कृपया इस घटना और दिए गए विवरण की समीक्षा करें।' : 'Request: Please review the incident and the information provided above.',
  ].join('\n\n') + '\n'
}

export function evidencePackage(incident: Incident, language: Language, exportedAt: string) {
  return JSON.stringify({ format: 'internproof-complaint-evidence', version: 1, exportedAt, notice: 'User-prepared draft; not a submission or an official acknowledgement.',
    draft: complaintText(incident, language), timeline: chronological(incident.entries).map(({ date, detail }) => ({ date, detail })),
    evidence: incident.evidence.map(({ origin,text }) => ({ origin,text })),
  }, null, 2) + '\n'
}
