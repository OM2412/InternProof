import { browser } from './browser.ts'
import { extractRecruitmentText } from './extraction.ts'
import { createOverlay } from './overlay.ts'
import { parseStartScan } from './protocol.ts'
import type { ContentRequest, ScanMode } from './protocol.ts'
import { ok, readAnalysis } from './view.ts'

const world = globalThis as typeof globalThis & { __internProofContentReady?: boolean }

function install() {
  let current: (() => void) | undefined

  async function scan(mode: ScanMode) {
    current?.()
    const controller = new AbortController()
    const { signal } = controller
    const overlay = createOverlay(document, () => {
      controller.abort()
      overlay.remove()
      if (current === dismiss) current = undefined
    })
    function dismiss() {
      controller.abort()
      overlay.remove()
    }
    current = dismiss
    const cancel = () => {
      controller.abort()
      overlay.announce('Scan canceled.')
      overlay.message('Scan canceled', 'No finding was saved. Start a new scan from the InternProof toolbar button.')
      overlay.focus()
    }
    const request = async (message: ContentRequest) => {
      const response = await browser.runtime.sendMessage(message)
      if (!ok(response)) throw new Error('Extension request failed')
      return response
    }
    overlay.progress('extraction', mode === 'selection' ? 'Reading your text selection…' : 'Reading the page content you approved…')
    overlay.cancelControl(cancel)
    try {
      const scanAnimation = overlay.startScanAnimation()
      const extraction = extractRecruitmentText(document, mode, signal)
      // Capture the range before moving focus into the overlay.
      overlay.focus()
      const result = await extraction
      signal.throwIfAborted()
      if (!('unavailable' in result)) overlay.setScanTarget(result.targetElement ?? null)
      if ('unavailable' in result || !result.text.trim()) {
        overlay.finishScanAnimation()
        const selectionMissing = 'unavailable' in result && result.unavailable === 'selection'
        overlay.progress('extraction', 'No readable text extracted.')
        overlay.message(selectionMissing ? 'No page text selected' : 'No readable recruitment text',
          'Select a shorter excerpt in the top-level page (outside forms and embedded frames), or copy recruitment text into the student scanner yourself.')
        return
      }
      const { text, limited, scopeLabel } = result
      overlay.progress('analysis', 'Checking the extracted wording with the local analyzer…')
      const response = await request({ type: 'analyze', text })
      signal.throwIfAborted()
      const analysis = readAnalysis(response, text)
      if (!analysis) throw new Error('Invalid analysis')
      overlay.progress('evidence', 'Checking the exact evidence span…')
      await scanAnimation
      signal.throwIfAborted()
      overlay.renderResult(text, analysis, limited, {
        save: async () => { await request({ type: 'save', text }) },
        openWorkspace: async () => { await request({ type: 'open-workspace' }) },
        openReports: async () => { await request({ type: 'open-reports' }) },
      }, scopeLabel)
      overlay.progress('completion', 'Scan complete. Nothing was saved or sent automatically.')
    } catch {
      overlay.finishScanAnimation()
      if (!signal.aborted) {
        overlay.announce('Scan did not finish.')
        overlay.message('Could not finish this scan', 'Try again with a smaller text selection. No finding was saved.')
      }
    }
  }

  browser.runtime.onMessage.addListener((message, sender, respond) => {
    const start = parseStartScan(message)
    if (sender.id !== browser.runtime.id || sender.tab || !start) return
    respond(true)
    void scan(start.mode)
  })
}

if (!world.__internProofContentReady) {
  world.__internProofContentReady = true
  install()
}
