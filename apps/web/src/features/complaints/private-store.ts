import { expiryMs, maxIncidents, ready } from './incident.ts'
import type { Incident } from './incident.ts'

interface Consent { generation: string; grantedAt: number; key: CryptoKey }
interface Stored { id: string; version: number; updatedAt: number; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer }
export interface PrivateHistory { consent: { generation: string; grantedAt: number } | null; items: Incident[] }

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve,reject) => {
    operation.onsuccess = () => resolve(operation.result)
    operation.onerror = () => reject(operation.error)
  })
}
const aad = (id: string, version: number, updatedAt: number) => new TextEncoder().encode(JSON.stringify(['internproof-complaints-v1',id,version,updatedAt]))

export function createPrivateStore({ name = 'internproof-complaints-v1', factory, secure = () => globalThis.isSecureContext, now = Date.now }: {
  name?: string; factory?: IDBFactory; secure?: () => boolean; now?: () => number;
} = {}) {
  async function transact<T>(mode: IDBTransactionMode, run: (meta: IDBObjectStore, records: IDBObjectStore) => Promise<T>): Promise<T> {
    const indexed = factory ?? globalThis.indexedDB
    if (!secure() || !crypto.subtle || !indexed) throw new Error('Secure-context private storage is unavailable.')
    const opening = indexed.open(name,1)
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('consent')
      opening.result.createObjectStore('incidents',{ keyPath: 'id' })
    }
    const db = await request(opening)
    db.onversionchange = () => db.close()
    try {
      const tx = db.transaction(['consent','incidents'], mode)
      const committed = new Promise<void>((resolve,reject) => {
        tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error ?? new Error('Local storage transaction failed.'))
      })
      try {
        const [value] = await Promise.all([run(tx.objectStore('consent'),tx.objectStore('incidents')),committed])
        return value
      } catch (error) { try { tx.abort() } catch { /* already completed */ } throw error }
    } finally { db.close() }
  }
  const current = (store: IDBObjectStore) => request<Consent | undefined>(store.get('current'))
  const scoped = (consent: Consent | undefined, generation: string) => {
    if (!consent || consent.generation !== generation) throw new Error('Storage permission changed. Reload before saving.')
    return consent
  }
  async function load(): Promise<PrivateHistory> {
    const { consent, kept } = await transact('readwrite', async (meta,records) => {
      const consent = await current(meta)
      const kept: Stored[] = []
      for (const row of await request<Stored[]>(records.getAll())) {
        if (!consent || now() - row.updatedAt >= expiryMs) await request(records.delete(row.id))
        else kept.push(row)
      }
      return { consent, kept }
    })
    if (!consent) return { consent: null, items: [] }
    const items = await Promise.all(kept.map(async (row) => {
      const bytes = await crypto.subtle.decrypt({ name:'AES-GCM',iv:row.iv,additionalData:aad(row.id,row.version,row.updatedAt) },consent.key,row.data)
      const value = JSON.parse(new TextDecoder().decode(bytes)) as Incident
      if (value.id !== row.id || value.version !== row.version || value.updatedAt !== row.updatedAt || !ready(value)) throw new Error('Stored record could not be verified.')
      return value
    }))
    await transact('readonly', async (meta) => scoped(await current(meta),consent.generation))
    return { consent: { generation:consent.generation,grantedAt:consent.grantedAt },items:items.sort((a,b) => b.updatedAt-a.updatedAt) }
  }
  return {
    load,
    async enable(approved: boolean) {
      if (!approved || !secure() || !crypto.subtle) throw new Error('Private storage requires consent and a secure context.')
      const key = await crypto.subtle.generateKey({ name:'AES-GCM',length:256 },false,['encrypt','decrypt'])
      await transact('readwrite', async (meta) => {
        if (!await current(meta)) await request(meta.put({ generation:crypto.randomUUID(),grantedAt:now(),key } satisfies Consent,'current'))
      })
      return load()
    },
    async save(value: Incident, generation: string) {
      if (!ready(value)) throw new Error('Complete the review before saving.')
      const key = await transact('readonly', async (meta) => scoped(await current(meta),generation).key)
      const incident = { ...value, version:value.version+1, updatedAt:now() }
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt({ name:'AES-GCM',iv,additionalData:aad(incident.id,incident.version,incident.updatedAt) },key,new TextEncoder().encode(JSON.stringify(incident)))
      await transact('readwrite', async (meta,records) => {
        scoped(await current(meta),generation)
        const previous = await request<Stored | undefined>(records.get(incident.id))
        if ((previous?.version ?? 0) !== value.version || (previous && now() - previous.updatedAt >= expiryMs)) throw new Error('This draft changed, expired or was deleted. Open the latest copy before saving.')
        if (!previous && await request(records.count()) >= maxIncidents) throw new Error('History is full. Delete a draft first.')
        await request(records.put({ id:incident.id,version:incident.version,updatedAt:incident.updatedAt,iv,data } satisfies Stored))
      })
      return incident
    },
    remove: (id: string, generation: string) => transact('readwrite', async (meta,records) => {
      scoped(await current(meta),generation); await request(records.delete(id))
    }),
    revoke: () => transact('readwrite', async (meta,records) => { await request(records.clear()); await request(meta.clear()) }),
  }
}

export const complaintStore = createPrivateStore()
