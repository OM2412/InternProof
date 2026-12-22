import type { OpportunityAnalysis } from './analyzer-adapter.ts'
import type { StorageArea } from './browser.ts'
import { workspaceOrigin } from './protocol.ts'

const savedKey = 'savedFindingsV1'
const workspaceKey = 'workspaceOriginV1'
export const syncLinksKey = 'syncLinksV1'
const maximumSaved = 30
export const defaultWorkspaceOrigin = 'http://localhost:5173'

export type SavedFinding = {
  id: string
  kind: OpportunityAnalysis['kind']
  explanation: string
  evidence: string | null
  savedAt: string
}

export function createStorage(area: StorageArea, now = () => new Date().toISOString()) {
  let queued: Promise<unknown> = Promise.resolve()
  function write<T>(change: () => Promise<T>): Promise<T> {
    const next = queued.then(change)
    queued = next.catch(() => {})
    return next
  }

  async function readList(): Promise<SavedFinding[]> {
    const saved = (await area.get([savedKey]))[savedKey]
    if (!Array.isArray(saved)) return []
    const items = saved.map((item: SavedFinding) => typeof item.id === 'string' ? item : { ...item, id: crypto.randomUUID() })
    if (items.some((item, index) => item !== saved[index])) await area.set({ [savedKey]: items })
    return items
  }

  return {
    list: () => write(readList),
    save: (analysis: OpportunityAnalysis) => write(async () => {
      const item: SavedFinding = { id: crypto.randomUUID(), kind: analysis.kind, explanation: analysis.explanation, evidence: analysis.evidence?.text ?? null, savedAt: now() }
      await area.set({ [savedKey]: [item, ...await readList()].slice(0, maximumSaved) })
    }),
    clear: () => write(() => area.remove([savedKey, syncLinksKey])),
    getOrigin: async () => {
      const value = (await area.get([workspaceKey]))[workspaceKey]
      return (typeof value === 'string' && workspaceOrigin(value)) || defaultWorkspaceOrigin
    },
    setOrigin: (origin: string) => write(async () => {
      const validated = workspaceOrigin(origin)
      if (!validated) throw new Error('Invalid workspace origin')
      await area.set({ [workspaceKey]: validated })
    }),
  }
}
