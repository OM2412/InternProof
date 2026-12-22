import { browser } from './browser.ts'
import { installReporting } from './popup-report.ts'
import { installSync } from './popup-sync.ts'
import { workspaceOrigin } from './protocol.ts'
import type { PopupRequest, ScanMode } from './protocol.ts'
import { element, findingLabels, findingMeta, ok } from './view.ts'

function field<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing popup element: ${id}`)
  return node as T
}

const notice = field('notice')
const selection = field<HTMLButtonElement>('scan-selection')
const page = field<HTMLButtonElement>('scan-page')
const findings = field('findings')
const savedEmpty = field('saved-empty')
const savedCount = field('saved-count')
const savedJump = field<HTMLButtonElement>('saved-jump')
const form = field<HTMLFormElement>('workspace-form')
const origin = field<HTMLInputElement>('workspace-origin')
const saveOrigin = field<HTMLButtonElement>('save-origin')
const clear = field<HTMLButtonElement>('clear-findings')
const refreshSync = installSync(field)
installReporting(field)

const tabs = [
  { tab: field<HTMLButtonElement>('tab-scan'), panel: field('panel-scan') },
  { tab: field<HTMLButtonElement>('tab-saved'), panel: field('panel-saved') },
  { tab: field<HTMLButtonElement>('tab-tools'), panel: field('panel-tools') },
] as const

function setNotice(message: string, state: 'info' | 'loading' | 'error' | 'success' = 'info') {
  notice.textContent = message
  if (message) notice.dataset.state = state
  else delete notice.dataset.state
}

function selectTab(index: number, moveFocus = false) {
  tabs.forEach(({ tab, panel }, i) => {
    const active = i === index
    tab.setAttribute('aria-selected', String(active))
    tab.tabIndex = active ? 0 : -1
    panel.hidden = !active
    if (active && moveFocus) tab.focus()
  })
}

tabs.forEach(({ tab }, index) => {
  tab.addEventListener('click', () => selectTab(index))
  tab.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); selectTab((index + 1) % tabs.length, true) }
    if (event.key === 'ArrowLeft') { event.preventDefault(); selectTab((index + tabs.length - 1) % tabs.length, true) }
  })
})

savedJump.addEventListener('click', () => selectTab(1, true))

const send = (request: PopupRequest) => browser.runtime.sendMessage(request)

async function start(mode: ScanMode) {
  selection.disabled = page.disabled = true
  setNotice('Opening the on-page scanner…', 'loading')
  try {
    const response = await send({ type: 'start', mode })
    if (!ok(response)) {
      setNotice('This tab cannot be scanned. Browser settings, extension stores, PDFs, local files, and restricted pages are unsupported. Open a standard HTTP or HTTPS webpage and try again.', 'error')
      return
    }
    window.close()
  } catch {
    setNotice('Could not start a scan. Reopen InternProof and try again.', 'error')
  } finally {
    selection.disabled = page.disabled = false
  }
}

async function refresh() {
  const result = await send({ type: 'settings' })
  if (!ok(result) || !Array.isArray(result.findings) || typeof result.origin !== 'string') throw new Error('Storage unavailable')
  origin.value = result.origin
  origin.disabled = saveOrigin.disabled = false
  findings.replaceChildren()
  refreshSync(result.findings)

  const validItems = result.findings.filter(
    (item): item is { kind: keyof typeof findingLabels; evidence?: unknown } =>
      Boolean(item && typeof item === 'object' && 'kind' in item && Object.hasOwn(findingLabels, item.kind)),
  )

  const count = validItems.length
  savedCount.textContent = `${count} saved`
  savedJump.dataset.hasItems = String(count > 0)
  clear.disabled = count === 0
  savedEmpty.hidden = count > 0

  for (const item of validItems) {
    const meta = findingMeta[item.kind]
    const row = element(document, 'li', undefined, 'finding-card')
    const badge = element(document, 'span', meta.label, 'pill')
    badge.dataset.tone = meta.tone
    const excerpt = typeof item.evidence === 'string' && item.evidence.trim()
      ? `“${item.evidence}”`
      : 'No highlighted excerpt saved.'
    row.append(badge, element(document, 'p', excerpt, 'finding-quote'))
    findings.append(row)
  }
}

selection.addEventListener('click', () => void start('selection'))
page.addEventListener('click', () => void start('page'))

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const value = workspaceOrigin(origin.value)
  if (!value) {
    setNotice('Enter only an HTTPS site origin or a local HTTP address without a path.', 'error')
    return
  }
  saveOrigin.disabled = true
  void send({ type: 'workspace', origin: value }).then((result) => {
    setNotice(ok(result) ? 'Workspace address saved.' : 'Could not save the workspace address.', ok(result) ? 'success' : 'error')
  }, () => {
    setNotice('Could not save the workspace address.', 'error')
  }).finally(() => { saveOrigin.disabled = false })
})

clear.addEventListener('click', () => {
  clear.disabled = true
  void send({ type: 'clear' }).then(async (response) => {
    if (!ok(response)) throw new Error('Could not clear storage')
    await refresh()
    setNotice('Saved findings deleted.', 'success')
  }).catch(() => {
    clear.disabled = false
    setNotice('Could not delete saved findings.', 'error')
  })
})

clear.disabled = true
void refresh().catch(() => {
  setNotice('Local extension storage is unavailable. You can still scan text.', 'error')
})
