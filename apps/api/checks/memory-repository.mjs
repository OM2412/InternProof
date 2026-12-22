import { randomUUID } from 'node:crypto'

// Test-only adapter for exercising the HTTP and application layers without a database.
export function memoryRepository() {
  const accounts = new Map()
  const records = new Map()
  const mutations = new Map()
  return {
    ready: async () => true,
    async account(identity) {
      const key = JSON.stringify(identity)
      if (!accounts.has(key)) accounts.set(key, { id: randomUUID() })
      return accounts.get(key)
    },
    async list(owner, resource, after) {
      const items = [...records.values()].filter((item) => item.owner === owner && item.resource === resource && !item.receipt.deleted &&
        (after === null || item.receipt.id > after)).map(({ receipt, data }) => ({ ...receipt, data }))
      return { items, next: null }
    },
    async get(owner, resource, id) {
      const item = records.get(JSON.stringify([owner, resource, id]))
      return item && !item.receipt.deleted ? { ...item.receipt, data: item.data } : null
    },
    async mutate(owner, resource, id, input) {
      const key = JSON.stringify([owner, resource, id])
      const operation = JSON.stringify([key, input.mutationId])
      const previous = records.get(key)?.receipt
      const replay = mutations.get(operation)
      if (replay?.input === JSON.stringify(input)) return { receipt: replay.receipt }
      if (replay || (previous?.version ?? 0) !== input.expectedVersion) return { conflict: true, current: previous }
      const receipt = { id, version: input.expectedVersion + 1, deleted: input.data === null, updatedAt: '2030-01-01T00:00:00.000Z' }
      records.set(key, { owner, resource, receipt, data: input.data })
      mutations.set(operation, { input: JSON.stringify(input), receipt })
      return { receipt }
    },
  }
}
