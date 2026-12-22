import { createApiClient, SyncError } from '../../contracts/v1/client.ts'
import { createSyncSession } from '../../contracts/v1/sync.ts'
import type { SyncLink, SyncState } from '../../contracts/v1/sync.ts'
import { isUuid, scanCopy } from '../../contracts/v1/validation.ts'
import type { Receipt, ScanCopy } from '../../contracts/v1/contracts.ts'
import { browser } from './browser.ts'
import { syncLinksKey } from './storage.ts'
import { element } from './view.ts'

const apiOrigin = 'http://localhost:8787'

function createExtensionSyncState(): SyncState {
  return {
    link: async (key, update) => navigator.locks.request('internproof-sync-links', async () => {
      const area = browser.storage.local
      const links = ((await area.get([syncLinksKey]))[syncLinksKey] ?? {}) as Record<string, SyncLink>
      const previous = links[key]
      if (!update) return previous
      const next = update(previous)
      if (next !== previous) {
        if (next) links[key] = next
        else delete links[key]
        await area.set({ [syncLinksKey]: links })
      }
      return next
    }),
  }
}

export function installSync(field: <T extends HTMLElement>(id: string) => T) {
  const form = field<HTMLFormElement>('sync-session')
  const status = field('sync-status')
  const controls = field('sync-controls')
  const connect = field<HTMLButtonElement>('sync-connect')
  const disconnect = field<HTMLButtonElement>('sync-disconnect')
  const select = field<HTMLSelectElement>('sync-finding')
  const consent = field<HTMLInputElement>('sync-consent')
  const upload = field<HTMLButtonElement>('sync-upload')
  const review = field<HTMLButtonElement>('sync-review')
  const rebase = field<HTMLButtonElement>('sync-rebase')
  const preview = field('sync-preview')
  const remote = field('sync-remote')
  const copies = new Map<string, ScanCopy>()
  let session: ReturnType<typeof createSyncSession> | undefined
  let busy = false
  let conflict: SyncError | undefined
  let reviewed: Receipt | null | undefined

  function buttons() {
    select.disabled = disconnect.disabled = busy
    consent.disabled = busy || !copies.has(select.value)
    upload.disabled = consent.disabled || !consent.checked
    review.disabled = busy || !copies.has(select.value)
    rebase.hidden = !conflict || reviewed === undefined
    rebase.disabled = busy
  }

  function changed() {
    const chosen = copies.get(select.value)
    consent.checked = false; remote.hidden = true; conflict = undefined; reviewed = undefined
    preview.textContent = chosen ? JSON.stringify(chosen, null, 2) : 'Choose an eligible saved finding.'
    buttons()
  }

  function close() { session = undefined; form.hidden = false; controls.hidden = true; changed() }
  async function run(action: () => Promise<void>) {
    busy = true; connect.disabled = true; status.textContent = 'Working…'; buttons()
    try { await action() }
    catch (error) {
      status.textContent = error instanceof SyncError ? error.message : 'Sync could not access local storage.'
      if (error instanceof SyncError && error.code === 'expired') close()
      if (error instanceof SyncError && error.code === 'conflict') { conflict = error; reviewed = undefined; remote.hidden = true }
    } finally { busy = false; connect.disabled = false; buttons() }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const token = String(new FormData(form).get('token') ?? '').trim()
    form.reset()
    void run(async () => {
      const client = createApiClient(apiOrigin, token)
      session = createSyncSession(client, await client.account(), createExtensionSyncState())
      field('sync-account').textContent = `Connected account: ${session.account.id}`
      form.hidden = true; controls.hidden = false; status.textContent = 'Connected. No findings have been uploaded.'
    })
  })
  disconnect.addEventListener('click', () => { close(); status.textContent = 'Disconnected. Local findings are unchanged.' })
  select.addEventListener('change', changed)
  consent.addEventListener('change', buttons)
  upload.addEventListener('click', () => {
    const copy = copies.get(select.value)
    if (!session || !consent.checked || !copy) return
    const active = session
    void run(async () => {
      const result = await active.push('scans', select.value, copy)
      changed(); status.textContent = `Last acknowledged version: ${result.version}. Review the server copy to check for newer edits.`
    })
  })
  review.addEventListener('click', () => {
    if (!session) return
    const active = session
    void run(async () => {
      try {
        const copy = await active.review('scans', select.value)
        reviewed = copy; remote.textContent = JSON.stringify(copy.data, null, 2)
      } catch (error) {
        if (!(error instanceof SyncError) || error.code !== 'not_found') throw error
        reviewed = conflict?.current ?? null; remote.textContent = 'No active server copy for this finding.'
      }
      remote.hidden = false; status.textContent = 'Server review complete.'
    })
  })
  rebase.addEventListener('click', () => {
    if (!session || reviewed === undefined) return
    const active = session; const base = reviewed
    void run(async () => {
      await active.resetBase('scans', select.value, base)
      changed(); status.textContent = 'New base recorded. Nothing was sent.'
    })
  })

  return (saved: unknown[]) => {
    copies.clear()
    select.replaceChildren(element(document, 'option', 'Choose an eligible finding'))
    select.options[0]!.value = ''
    for (const value of saved) {
      if (!value || typeof value !== 'object' || !('id' in value) || !isUuid(value.id) || !('kind' in value)) continue
      const text = 'evidence' in value && typeof value.evidence === 'string' ? value.evidence : null
      const data = scanCopy({ kind: value.kind, evidence: text ? { text, start: 0, end: text.length } : null })
      if (!data) continue
      copies.set(value.id, data)
      const option = element(document, 'option', `${data.kind} — ${text?.slice(0, 45) ?? 'no evidence'}`)
      option.value = value.id
      select.append(option)
    }
    changed()
  }
}
