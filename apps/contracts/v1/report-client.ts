import { researchRequests } from './research-client.ts'
import { validateApiOrigin } from './client.ts'
import { challenge, dayKey, moderation, submission } from './report-validation.ts'
import { isUuid } from './validation.ts'
import type { Challenge, ModerationDecision, PublicCampaign, PublicSnapshot, ReportDetail, ReportPage, ReportRecord, ReportSubmission } from './reports.ts'

export class ReportRequestError extends Error {
  readonly status: number
  constructor(status: number) {
    super(({ 0: 'The service is disconnected or blocked by browser policy. Check the connection and try again.',
      400: 'Check the report fields and remove credentials, links in notes, or other private information.',
      401: 'The session expired or the access token is invalid. Reconnect with a fresh API token.',
      403: 'This account or browser origin is not authorized.', 404: 'No matching record was found.',
      409: 'This may be a duplicate or the record changed. Check the latest history or queue before retrying.',
      429: 'Too many requests. Wait before trying again.', 503: 'Reporting is unavailable until the service prerequisites are ready.',
    } as Record<number, string>)[status] ?? 'Reporting could not complete the request.')
    this.status = status
  }
}

export const reportProblem = (error: unknown) => error instanceof ReportRequestError ? error.message : 'Could not complete the reporting request.'

export function createReportClient(origin: string, token?: string, transport: typeof fetch = fetch) {
  const target = validateApiOrigin(origin)
  if (!target || (token !== undefined && (token.length > 8000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/u.test(token)))) throw new ReportRequestError(400)
  async function request<T>(path: string, { method = 'GET', body, signal }: { method?: string; body?: object; signal?: AbortSignal } = {}): Promise<T> {
    const timeout = AbortSignal.timeout(12_000)
    let response: Response
    try {
      response = await transport(`${target}/v1${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body),
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout })
    } catch { throw new ReportRequestError(0) }
    if (!response.ok) throw new ReportRequestError(response.status)
    if (response.status === 204) return undefined as T
    try { return await response.json() as T } catch { throw new ReportRequestError(503) }
  }
  function id(value: string) { if (!isUuid(value)) throw new ReportRequestError(400); return value }
  function payload<T extends object>(data: T | null) { if (!data) throw new ReportRequestError(400); return data }
  return {
    research: researchRequests(request, id, payload),
    status: (signal?: AbortSignal) => request<{ enabled: boolean }>('/reports/status', { signal }),
    catalog: () => request<PublicCampaign[]>('/intelligence/campaigns'),
    account: () => request<{ id: string }>('/me'),
    submit: (value: ReportSubmission) => request<ReportRecord>('/reports', { method: 'POST', body: payload(submission(value)) }),
    history: (after?: string) => request<ReportPage>(`/reports${after ? `?after=${id(after)}` : ''}`),
    report: (report: string) => request<ReportDetail>(`/reports/${id(report)}`),
    challenge: (report: string, value: Challenge) => request<ReportRecord>(`/reports/${id(report)}/challenges`, { method: 'POST', body: payload(challenge(value)) }),
    queue: (state: string, after?: string) => request<ReportPage>(`/moderation?state=${encodeURIComponent(state)}${after ? `&after=${id(after)}` : ''}`),
    review: (report: string) => request<ReportDetail>(`/moderation/${id(report)}`),
    moderate: (report: string, value: ModerationDecision) => request<ReportRecord>(`/moderation/${id(report)}`, { method: 'PUT', body: payload(moderation(value)) }),
    snapshot: (from?: string, to?: string, signal?: AbortSignal) => {
      const query = new URLSearchParams()
      if (dayKey(from)) query.set('from', from)
      if (dayKey(to)) query.set('to', to)
      return request<PublicSnapshot>(`/intelligence?${query}`, { signal })
    },
    eventsUrl: `${target}/v1/intelligence/events`,
  }
}

export type ReportClient = ReturnType<typeof createReportClient>