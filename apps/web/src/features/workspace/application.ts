export const applicationStatuses = ['saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'] as const
export type ApplicationStatus = typeof applicationStatuses[number]

export const statusLabels: Record<ApplicationStatus, string> = {
  saved: 'Saved', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Rejected', withdrawn: 'Withdrawn',
}

export interface ApplicationDraft {
  company: string
  position: string
  sourceUrl: string
  deadline: string
  status: ApplicationStatus
  notes: string
}

export interface StatusChange {
  from: ApplicationStatus | null
  to: ApplicationStatus
  at: string
}

export interface ApplicationRecord extends ApplicationDraft {
  id: number
  createdAt: string
  updatedAt: string
  archivedAt: string | null
  history: StatusChange[]
}

export function applicationIdentity({ company, position }: Pick<ApplicationDraft, 'company' | 'position'>): string {
  const normalize = (text: string) => text.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
  return JSON.stringify([normalize(company), normalize(position)])
}

export class ApplicationInputError extends Error {}

export function normalizeApplication(draft: ApplicationDraft): ApplicationDraft {
  const { status, deadline, notes } = draft
  const company = draft.company.trim()
  const position = draft.position.trim()
  let sourceUrl = draft.sourceUrl.trim()
  if (!company || !position) throw new ApplicationInputError('Enter a company and a position.')
  if (!applicationStatuses.includes(status)) throw new ApplicationInputError('Choose a valid application stage.')
  if (sourceUrl) {
    let url: URL
    try { url = new URL(sourceUrl) } catch { throw new ApplicationInputError('Enter a full HTTP or HTTPS source URL.') }
    if (!/^https?:\/\//i.test(sourceUrl) || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new ApplicationInputError('Use a full HTTP or HTTPS source URL without sign-in details.')
    }
    sourceUrl = url.href
  }
  if (deadline) {
    const date = new Date(`${deadline}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || deadline.startsWith('0000') ||
      !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== deadline) {
      throw new ApplicationInputError('Enter a valid application deadline.')
    }
  }
  return { company, position, sourceUrl, deadline, status, notes }
}

export function createApplication(draft: ApplicationDraft, at: string): Omit<ApplicationRecord, 'id'> {
  return { ...draft, createdAt: at, updatedAt: at, archivedAt: null, history: [{ from: null, to: draft.status, at }] }
}

export function changeApplicationStatus(record: ApplicationRecord, to: ApplicationStatus, at: string): ApplicationRecord {
  if (!applicationStatuses.includes(to)) throw new ApplicationInputError('Choose a valid application stage.')
  if (record.status === to) return record
  return { ...record, status: to, updatedAt: at, history: [...record.history, { from: record.status, to, at }] }
}

export function editApplication(record: ApplicationRecord, draft: ApplicationDraft, at: string): ApplicationRecord {
  return { ...changeApplicationStatus(record, draft.status, at), ...draft, updatedAt: at }
}
