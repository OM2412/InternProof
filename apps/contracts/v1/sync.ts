import { SyncError } from './client.ts'
import type { ApiClient } from './client.ts'
import type { Account, CopyTypes, Mutation, Receipt, Resource } from './contracts.ts'

export interface SyncLink {
  id: string
  version: number
  pending?: { fingerprint: string; mutationId: string }
  last?: { fingerprint: string; receipt: Receipt }
}

// An update must be atomic. Only identifiers, versions and a digest are persisted, never tokens or payloads.
export interface SyncState {
  link(key: string, update?: (previous: SyncLink | undefined) => SyncLink | undefined): Promise<SyncLink | undefined>
}

export function createSyncSession(client: ApiClient, account: Account, state: SyncState) {
  const key = (resource: Resource, local: string) => JSON.stringify([client.origin, account.id, resource, local])
  return {
    account,
    async push<R extends Resource>(resource: R, local: string, data: CopyTypes[R] | null): Promise<Receipt> {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)))
      const fingerprint = [...new Uint8Array(bytes)].map((code) => code.toString(16).padStart(2, '0')).join('')
      const address = key(resource, local)
      const link = await state.link(address, (previous) => {
        if (data === null && !previous?.version) throw new SyncError('not_found')
        if (previous?.pending || previous?.last?.fingerprint === fingerprint) return previous
        return { id: previous?.id ?? crypto.randomUUID(), version: previous?.version ?? 0, pending: { fingerprint, mutationId: crypto.randomUUID() } }
      })
      if (!link?.pending && link?.last?.fingerprint === fingerprint) return link.last.receipt
      if (!link?.pending || link.pending.fingerprint !== fingerprint) throw new SyncError('conflict')
      const mutation: Mutation<R> = { mutationId: link.pending.mutationId, expectedVersion: link.version, data }
      const report = await client.put(resource, link.id, mutation)
      await state.link(address, (previous) => previous?.pending?.mutationId === mutation.mutationId
        ? { id: link.id, version: report.version, last: { fingerprint, receipt: report } } : previous)
      return report
    },
    async review<R extends Resource>(resource: R, local: string) {
      const link = await state.link(key(resource, local))
      if (!link) throw new SyncError('not_found')
      return client.get(resource, link.id)
    },
    async resetBase(resource: Resource, local: string, current: Receipt | null) {
      await state.link(key(resource, local), (previous) => {
        if (!previous || (current && previous.id !== current.id)) throw new SyncError('conflict')
        return { id: previous.id, version: current?.version ?? 0 }
      })
    },
    list: client.list,
  }
}
