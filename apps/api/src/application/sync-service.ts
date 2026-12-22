import { isUuid, parseMutation } from '../../../contracts/v1/validation.ts'
import type { Resource } from '../../../contracts/v1/contracts.ts'
import type { IdentityVerifier, Repository } from '../domain/ports.ts'
import { ApiError } from './errors.ts'

export function createSyncService(repo: Repository, identity: IdentityVerifier) {
  async function principal(authorization?: string, needsModerator = false) {
    const match = authorization && authorization.length <= 8192 && /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/u.exec(authorization)
    if (!match || !match[1]) throw new ApiError('unauthorized')
    const verified = await identity.verify(match[1])
    if (needsModerator && !verified.moderator) throw new ApiError('forbidden')
    const account = await repo.account(verified)
    return { id: account.id, moderator: verified.moderator === true }
  }
  return {
    ready: () => repo.ready(),
    principal,
    async account(authorization?: string) { return { id: (await principal(authorization)).id } },
    list(owner: string, resource: Resource, after: unknown) {
      if (after !== undefined && !isUuid(after)) throw new ApiError('invalid')
      return repo.list(owner, resource, after ?? null)
    },
    async get(owner: string, resource: Resource, id: unknown) {
      if (!isUuid(id)) throw new ApiError('invalid')
      const copy = await repo.get(owner, resource, id)
      if (!copy) throw new ApiError('not_found')
      return copy
    },
    async put(owner: string, resource: Resource, id: unknown, body: unknown) {
      const mutation = parseMutation(resource, body)
      if (!isUuid(id) || !mutation) throw new ApiError('invalid')
      const result = await repo.mutate(owner, resource, id, mutation)
      if ('conflict' in result) throw new ApiError('conflict', result.current)
      return result.receipt
    },
  }
}
