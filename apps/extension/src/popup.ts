import { browser } from './browser.ts'
import { installReporting } from './popup-report.ts'
import { installSync } from './popup-sync.ts'
import { workspaceOrigin } from './protocol.ts'
import type { PopupRequest, ScanMode } from './protocol.ts'
import { element, findingLabels, ok } from './view.ts'

function field<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing popup element: ${id}`)
  return node as T
}

const notice = field('notice')
const selection = field<HTMLButtonElement>('scan-selection')
const page = field<HTMLButtonElement>('scan-page')
const findings = field('findings')
const form = field<HTMLFormElement>('workspace-form')
const origin = field<HTMLInputElement>('workspace-origin')
const saveOrigin = field<HTMLButtonElement>('save-origin')
const clear = field<HTMLButtonElement>('clear-findings')
const refreshSync = installSync(field)
installReporting(field)

const send = (request: PopupRequest) => browser.runtime.sendMessage(request)

async function start(mode: ScanMode) {
  selection.disabled = page.disabled = true
  notice.textContent = 'Opening the on-page scanner…'
  try {
    const response = await send({ type: 'start', mode })
    if (!ok(response)) {
      notice.textContent = 'This page could not be scanned. Browser settings, stores, PDFs and restricted tabs are unsupported. For other pages, try a regular HTTP or HTTPS tab.'
      return
    }
    window.close()
  } catch { notice.textContent = 'Could not start a scan. Reopen InternProof and try again.' }
  finally { selection.disabled = page.disabled = false }
}

async function refresh() {
  const result = await send({ type: 'settings' })
  if (!ok(result) || !Array.isArray(result.findings) || typeof result.origin !== 'string') throw new Error('Storage unavailable')
  origin.value = result.origin
  origin.disabled = saveOrigin.disabled = false
  findings.replaceChildren()
  refreshSync(result.findings)
  clear.disabled = !result.findings.length
  if (!result.findings.length) findings.append(element(document, 'li', 'No locally saved findings.'))
  for (const item of result.findings) {
    if (!item || !Object.hasOwn(findingLabels, item.kind)) continue
    const label = findingLabels[item.kind as keyof typeof findingLabels]
    findings.append(element(document, 'li', `${label}${typeof item.evidence === 'string' ? ` — ${item.evidence}` : ''}`))
  }
}

selection.addEventListener('click', () => void start('selection'))
page.addEventListener('click', () => void start('page'))
form.addEventListener('submit', (event) => {
  event.preventDefault()
  const value = workspaceOrigin(origin.value)
  if (!value) { notice.textContent = 'Enter only an HTTPS site origin or a local HTTP address.'; return }
  saveOrigin.disabled = true
  void send({ type: 'workspace', origin: value }).then((result) => {
    notice.textContent = ok(result) ? 'Workspace address saved.' : 'Could not save the workspace address.'
  }, () => { notice.textContent = 'Could not save the workspace address.' }).finally(() => { saveOrigin.disabled = false })
})
clear.addEventListener('click', () => {
  clear.disabled = true
  void send({ type: 'clear' }).then(async (response) => {
    if (!ok(response)) throw new Error('Could not clear storage')
    await refresh()
    notice.textContent = 'Saved findings deleted.'
  }).catch(() => { clear.disabled = false; notice.textContent = 'Could not delete saved findings.' })
})
clear.disabled = true
void refresh().catch(() => { notice.textContent = 'Local extension storage is unavailable. You can still scan text.' })
