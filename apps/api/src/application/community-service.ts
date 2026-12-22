import { reportStates } from '../../../contracts/v1/reports.ts'
import { challenge, dayKey, moderation, submission } from '../../../contracts/v1/report-validation.ts'
import { isUuid } from '../../../contracts/v1/validation.ts'
import { ApiError } from './errors.ts'
import type { CommunityRepository, QueueFilter } from '../domain/community.ts'

const day = 86_400_000
const knownFilters: readonly string[] = [...reportStates, 'challenged', 'all']

function cursor(value: unknown) {
  if (value === undefined) return null
  if (!isUuid(value)) throw new ApiError('invalid')
  return value
}
function reportId(value: unknown) {
  if (!isUuid(value)) throw new ApiError('invalid')
  return value
}

export function publicWindow(from: unknown, to: unknown, now: Date) {
  const today = now.toISOString().slice(0, 10)
  const last = to === undefined ? today : to
  if (!dayKey(last) || last > today) throw new ApiError('invalid')
  const start = from === undefined ? new Date(Date.parse(last) - 89 * day).toISOString().slice(0, 10) : from
  if (!dayKey(start) || start > last || Date.parse(last) - Date.parse(start) >= 366 * day) throw new ApiError('invalid')
  return { from: start, to: last }
}

export function createCommunityService(repo: CommunityRepository, enabled: boolean, clock = () => new Date()) {
  async function available() { return enabled && await repo.ready().catch(() => false) }
  return {
    available,
    async requireAvailable() { if (!await available()) throw new ApiError('unavailable') },
    submit(owner: string, body: unknown) {
      const input = submission(body)
      if (!input) throw new ApiError('invalid')
      return repo.submit(owner, input)
    },
    list(owner: string, after: unknown) { return repo.page(owner, cursor(after), 'all') },
    detail(owner: string | null, id: unknown) { return repo.detail(owner, reportId(id)) },
    challenge(owner: string, id: unknown, body: unknown) {
      const input = challenge(body)
      if (!input) throw new ApiError('invalid')
      return repo.challenge(owner, reportId(id), input)
    },
    queue(after: unknown, filter: unknown) {
      if (filter !== undefined && (typeof filter !== 'string' || !knownFilters.includes(filter))) throw new ApiError('invalid')
      return repo.page(null, cursor(after), (filter ?? 'pending') as QueueFilter)
    },
    moderate(actor: string, id: unknown, body: unknown) {
      const decision = moderation(body)
      if (!decision) throw new ApiError('invalid')
      return repo.moderate(actor, reportId(id), decision)
    },
    catalog: () => repo.catalog(),
    snapshot(from: unknown, to: unknown) {
      const window = publicWindow(from, to, clock())
      return repo.snapshot(window.from, window.to)
    },
    revisions: repo.revisions,
  }
}
