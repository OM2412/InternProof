import { apiVersion } from './contracts.ts'
import type { Account, Copy, Mutation, Receipt, Resource } from './contracts.ts'
import { applicationCopy, isUuid, parseMutation, scanCopy } from './validation.ts'

type ClientFailure = 'offline' | 'expired' | 'forbidden' | 'not_found' | 'conflict' | 'invalid' | 'retry'

export class SyncError extends Error {
  readonly code: ClientFailure
  readonly current?: Receipt
  constructor(code: ClientFailure, current?: Receipt) {
    const messages: Record<ClientFailure, string> = {
      offline: 'The API is unreachable or blocked by browser policy. Check the connection and allowed origins; local data is unchanged.',
      expired: 'The access token is invalid or expired. Open a new sync session with a fresh token.',
      forbidden: 'Access was refused. Check the API origin, token scope, and allowed browser origins.',
      not_found: 'No active server copy was found.', conflict: 'The server copy changed. Review it before choosing what to send next.',
      invalid: 'The selected copy does not meet the sync privacy or format rules.', retry: 'The API could not finish the request. Retry without changing the selected copy.',
    }
    super(messages[code]); this.code = code; this.current = current
  }
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function receipt(body: unknown): Receipt | undefined {
  const value = object(body)
  if (!isUuid(value.id) || typeof value.version !== 'number' || !Number.isSafeInteger(value.version) || value.version < 1 ||
    typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt)) || typeof value.deleted !== 'boolean') return
  return { id: value.id, version: value.version, updatedAt: value.updatedAt, deleted: value.deleted }
}

export function validateApiOrigin(origin: string): string | null {
  try {
    const parsed = new URL(origin)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
    if (!(parsed.protocol === 'https:' || (local && parsed.protocol === 'http:')) || parsed.username || parsed.password ||
      parsed.search || parsed.hash || parsed.pathname !== '/') return null
    return parsed.origin
  } catch { return null }
}

export interface ApiClient {
  readonly origin: string
  account(): Promise<Account>
  get<R extends Resource>(resource: R, id: string): Promise<Copy<R>>
  list<R extends Resource>(resource: R, after?: string): Promise<{ items: Copy<R>[]; next: string | null }>
  put<R extends Resource>(resource: R, id: string, mutation: Mutation<R>): Promise<Receipt>
}

export function createApiClient(origin: string, token: string, transport: typeof fetch = fetch): ApiClient {
  const target = validateApiOrigin(origin)
  if (!target || token.length > 8000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/u.test(token)) throw new SyncError('invalid')
  async function request(path: string, body?: unknown): Promise<unknown> {
    let response: Response
    try {
      response = await transport(`${target}${apiVersion}${path}`, { method: body === undefined ? 'GET' : 'PUT',
        headers: { Authorization: `Bearer ${token}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', cache: 'no-store',
        redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12_000) })
    } catch { throw new SyncError('offline') }
    const payload = await response.json().catch(() => undefined) as unknown
    if (response.ok) return payload
    if (response.status === 409) throw new SyncError('conflict', receipt(object(object(payload).error).current))
    if (response.status === 401) throw new SyncError('expired')
    if (response.status === 403) throw new SyncError('forbidden')
    if (response.status === 404) throw new SyncError('not_found')
    if ([400, 413, 415].includes(response.status)) throw new SyncError('invalid')
    throw new SyncError('retry')
  }
  function copy<R extends Resource>(resource: R, payload: unknown): Copy<R> {
    const metadata = receipt(payload)
    const data = resource === 'applications' ? applicationCopy(object(payload).data) : scanCopy(object(payload).data)
    if (!metadata || metadata.deleted || !data) throw new SyncError('retry')
    return { ...metadata, data } as Copy<R>
  }
  function validId(id: string) { if (!isUuid(id)) throw new SyncError('invalid'); return id }
  return {
    origin: target,
    async account() { const value = object(await request('/me')); if (!isUuid(value.id)) throw new SyncError('retry'); return { id: value.id } },
    async get(resource, id) { return copy(resource, await request(`/${resource}/${validId(id)}`)) },
    async list(resource, after) {
      const result = object(await request(`/${resource}${after ? `?after=${validId(after)}` : ''}`))
      if (!Array.isArray(result.items) || result.items.length > 50 || !(result.next === null || isUuid(result.next))) throw new SyncError('retry')
      return { items: result.items.map((item) => copy(resource, item)), next: result.next }
    },
    async put(resource, id, mutation) {
      const safe = parseMutation(resource, mutation)
      if (!safe) throw new SyncError('invalid')
      const result = receipt(await request(`/${resource}/${validId(id)}`, safe))
      if (!result || result.id !== id) throw new SyncError('retry')
      return result
    },
  }
}
