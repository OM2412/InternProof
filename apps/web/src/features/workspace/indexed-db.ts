import type { SyncLink } from '../../../../contracts/v1/sync.ts'
import { applicationIdentity, changeApplicationStatus, createApplication, editApplication, normalizeApplication } from './application.ts'
import type { ApplicationRecord } from './application.ts'
import { DuplicateApplicationError, MissingWorkspaceRecordError } from './repository.ts'
import type { ScanRecord, WorkspaceRepository } from './repository.ts'

const databaseName = 'internproof-student-workspace'
const databaseVersion = 2
const identityIndex = 'byCompanyAndPosition'
type Store = 'scans' | 'applications' | 'syncLinks'
type StoredApplication = ApplicationRecord & { identity: string }

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result)
    operation.onerror = () => reject(operation.error)
  })
}

function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = factory.open(name, databaseVersion)
    let blocked = false
    opening.onblocked = () => { blocked = true; reject(new Error('Workspace storage is open in another tab.')) }
    opening.onerror = () => reject(opening.error)
    opening.onupgradeneeded = (event) => {
      if (blocked) { opening.transaction?.abort(); return }
      if (event.oldVersion < 1) {
        const db = opening.result
        db.createObjectStore('scans', { keyPath: 'id', autoIncrement: true })
        db.createObjectStore('applications', { keyPath: 'id', autoIncrement: true })
          .createIndex(identityIndex, 'identity', { unique: true })
      }
      if (event.oldVersion < 2) opening.result.createObjectStore('syncLinks')
    }
    opening.onsuccess = () => {
      const db = opening.result
      db.onversionchange = () => db.close()
      if (blocked) db.close()
      else resolve(db)
    }
  })
}

async function uniqueIdentity(store: IDBObjectStore, identity: string, currentId?: number) {
  const existing = await request(store.index(identityIndex).getKey(identity))
  if (existing !== undefined && existing !== currentId) throw new DuplicateApplicationError()
}

async function requiredRecord<T>(store: IDBObjectStore, id: number): Promise<T> {
  const record: T | undefined = await request(store.get(id))
  if (!record) throw new MissingWorkspaceRecordError()
  return record
}

export function createIndexedDbRepository({
  factory, name = databaseName, now = () => new Date().toISOString(),
}: { factory?: IDBFactory; name?: string; now?: () => string } = {}): WorkspaceRepository {
  async function transact<T>(stores: Store[], mode: IDBTransactionMode, operation: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    // Resolve indexedDB at call time: some browser settings deny even property access.
    const indexedDb = factory ?? globalThis.indexedDB
    if (!indexedDb) throw new Error('IndexedDB is unavailable in this browser.')
    const db = await openDatabase(indexedDb, name)
    try {
      const tx = db.transaction(stores, mode)
      const finished = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('Workspace storage transaction was cancelled.'))
      })
      try {
        const [value] = await Promise.all([operation(tx), finished])
        return value
      } catch (error) {
        try { tx.abort() } catch { /* The transaction may already have finished. */ }
        throw error
      }
    } finally {
      db.close()
    }
  }

  function writeApplication(id: number, update: (record: StoredApplication, store: IDBObjectStore) => Promise<StoredApplication> | StoredApplication) {
    return transact(['applications'], 'readwrite', async (tx) => {
      const store = tx.objectStore('applications')
      const previous = await requiredRecord<StoredApplication>(store, id)
      const next = await update(previous, store)
      if (next !== previous) await request(store.put(next))
    })
  }

  return {
    link: (key, update) => transact(['syncLinks'], update ? 'readwrite' : 'readonly', async (tx) => {
      const store = tx.objectStore('syncLinks')
      const previous = await request<SyncLink | undefined>(store.get(key))
      if (!update) return previous
      const next = update(previous)
      if (next && next !== previous) await request(store.put(next, key))
      if (!next && previous) await request(store.delete(key))
      return next
    }),
    load: () => transact(['scans', 'applications'], 'readonly', async (tx) => {
      const [scans, stored] = await Promise.all([
        request<ScanRecord[]>(tx.objectStore('scans').getAll()),
        request<StoredApplication[]>(tx.objectStore('applications').getAll()),
      ])
      const applications = stored.map(({ identity: _identity, ...record }) => record)
      return { scans, applications }
    }),
    addScan: (source, analysis) => transact(['scans'], 'readwrite', async (tx) => {
      const record: Omit<ScanRecord, 'id'> = { source, analysis, scannedAt: now(), saved: false }
      const id = await request(tx.objectStore('scans').add(record))
      return { ...record, id: Number(id) }
    }),
    saveOpportunity: (id, saved) => transact(['scans'], 'readwrite', async (tx) => {
      const store = tx.objectStore('scans')
      await request(store.put({ ...await requiredRecord<ScanRecord>(store, id), saved }))
    }),
    addApplication: (input) => transact(['applications'], 'readwrite', async (tx) => {
      const draft = normalizeApplication(input)
      const identity = applicationIdentity(draft)
      const store = tx.objectStore('applications')
      await uniqueIdentity(store, identity)
      await request(store.add({ ...createApplication(draft, now()), identity }))
    }),
    editApplication: (id, input) => writeApplication(id, async (previous, store) => {
      const draft = normalizeApplication(input)
      const identity = applicationIdentity(draft)
      await uniqueIdentity(store, identity, id)
      return { ...editApplication(previous, draft, now()), identity }
    }),
    moveApplication: (id, status) => writeApplication(id, (previous) => {
      const next = changeApplicationStatus(previous, status, now())
      return next === previous ? previous : { ...next, identity: previous.identity }
    }),
    archiveApplication: (id, archived) => writeApplication(id, (previous) => {
      if (Boolean(previous.archivedAt) === archived) return previous
      const at = now()
      return { ...previous, archivedAt: archived ? at : null, updatedAt: at }
    }),
    deleteApplication: (id) => transact(['applications'], 'readwrite', async (tx) => {
      await request(tx.objectStore('applications').delete(id))
    }),
    clear: () => transact(['scans', 'applications', 'syncLinks'], 'readwrite', async (tx) => {
      await Promise.all([request(tx.objectStore('scans').clear()), request(tx.objectStore('applications').clear()), request(tx.objectStore('syncLinks').clear())])
    }),
  }
}
