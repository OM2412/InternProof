import { analyzeExtractedText } from './analyzer-adapter.ts'
import { browser } from './browser.ts'
import { redactRecruitmentText } from './privacy.ts'
import { parseContentRequest, parsePopupRequest, senderRole, supportedPage } from './protocol.ts'
import type { ContentRequest, PopupRequest, StartScan } from './protocol.ts'
import { createStorage, defaultWorkspaceOrigin } from './storage.ts'

const storage = createStorage(browser.storage.local)
// Content scripts never need direct access to the browser's extension storage.
const storageRestricted = browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).then(() => true, () => false)
const invalid = { ok: false, error: 'invalid' } as const
const unsupported = { ok: false, error: 'unsupported' } as const

async function handlePopup(request: PopupRequest) {
  if (request.type === 'start') {
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
      if (tab?.id === undefined || !supportedPage(tab.url)) return unsupported
      const frames = await browser.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: ['content.js'] })
      const documentId = frames.find(({ frameId }) => frameId === 0)?.documentId
      if (!documentId) return unsupported
      const [stillActive] = await browser.tabs.query({ active: true, currentWindow: true })
      if (stillActive?.id !== tab.id || stillActive.url !== tab.url) return unsupported
      const start: StartScan = { type: 'show-scan', mode: request.mode }
      const response = await browser.tabs.sendMessage(tab.id, start, { documentId })
      return response === true ? { ok: true } : unsupported
    } catch { return unsupported }
  }
  if (!await storageRestricted) return { ok: false, error: 'storage' }
  if (request.type === 'settings') return { ok: true, origin: await storage.getOrigin(), findings: await storage.list() }
  if (request.type === 'workspace') await storage.setOrigin(request.origin)
  else await storage.clear()
  return { ok: true }
}

async function handleContent(request: ContentRequest) {
  if (request.type === 'open-workspace' || request.type === 'open-reports') {
    const origin = await storageRestricted ? await storage.getOrigin() : defaultWorkspaceOrigin
    await browser.tabs.create({ url: new URL(request.type === 'open-reports' ? '/workspace/reports' : '/workspace/reviews', origin).href })
    return { ok: true }
  }
  if (redactRecruitmentText(request.text) !== request.text) return invalid
  const analysis = analyzeExtractedText(request.text)
  if (request.type === 'analyze') return { ok: true, analysis }
  if (!await storageRestricted) return { ok: false, error: 'storage' }
  await storage.save(analysis)
  return { ok: true }
}

browser.runtime.onMessage.addListener((message, sender, respond) => {
  const role = senderRole(sender, browser.runtime.id, browser.runtime.getURL('popup.html'))
  if (!role) return
  const popup = role === 'popup' ? parsePopupRequest(message) : null
  const content = role === 'content' ? parseContentRequest(message) : null
  const operation = popup ? handlePopup(popup) : content ? handleContent(content) : null
  if (!operation) { respond(invalid); return }
  void operation.then(respond, () => respond({ ok: false, error: 'request' }))
  return true
})
