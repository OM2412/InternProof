import tokens from '../../web/src/styles/tokens.css?raw'
import styles from './overlay.css?raw'
import { evidenceParts } from './analyzer-adapter.ts'
import type { OpportunityAnalysis } from './analyzer-adapter.ts'
import { element, findingLabels, reportDraft } from './view.ts'

type Stage = 'extraction' | 'analysis' | 'evidence' | 'completion'
const stages: Record<Stage, string> = { extraction: 'Extract text', analysis: 'Analyze wording', evidence: 'Review evidence', completion: 'Complete' }

export function createOverlay(document: Document, dismiss: () => void) {
  const previous = document.activeElement as HTMLElement | null
  const host = document.createElement('div')
  host.setAttribute('data-internproof-preview', '')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`${tokens.replace(':root', ':host')}\n${styles}`)
  root.adoptedStyleSheets = [sheet]
  const panel = element(document, 'aside')
  panel.setAttribute('aria-labelledby', 'internproof-title')
  const header = element(document, 'header')
  const label = element(document, 'p', 'InternProof / Developer preview', 'eyebrow')
  const title = element(document, 'h2', 'Opportunity scan')
  title.id = 'internproof-title'
  const close = button('Dismiss panel', dismiss, 'secondary')
  header.append(label, title, close)
  const timeline = element(document, 'ol', undefined, 'stages')
  const steps = Object.entries(stages).map(([id, text]) => {
    const step = element(document, 'li', text)
    timeline.append(step)
    return { id, step }
  })
  const notice = element(document, 'p', '', 'notice')
  notice.setAttribute('role', 'status')
  notice.setAttribute('aria-atomic', 'true')
  const body = element(document, 'div', undefined, 'stack')
  panel.append(header, timeline, notice, body)
  root.append(panel)
  root.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Escape') { event.stopPropagation(); dismiss() }
  })
  document.documentElement.append(host)

  function button(text: string, click: () => void, variant = 'primary') {
    const control = element(document, 'button', text, variant)
    control.type = 'button'
    control.addEventListener('click', click)
    return control
  }

  function progress(stage: Stage, text: string) {
    const current = steps.findIndex(({ id }) => id === stage)
    steps.forEach(({ step }, index) => {
      step.classList.toggle('done', index < current || stage === 'completion')
      if (index === current) step.setAttribute('aria-current', 'step')
      else step.removeAttribute('aria-current')
    })
    notice.textContent = text
  }

  function message(title: string, text: string) {
    body.replaceChildren(element(document, 'h3', title), element(document, 'p', text, 'muted'))
  }

  function renderResult(source: string, analysis: OpportunityAnalysis, limited: boolean, actions: {
    save: () => Promise<void>; openWorkspace: () => Promise<void>; openReports: () => Promise<void>
  }) {
    const evidence = element(document, 'div', undefined, 'evidence')
    evidence.dir = 'auto'
    evidence.tabIndex = 0
    evidence.setAttribute('role', 'region')
    evidence.setAttribute('aria-label', 'Scanned text and highlighted evidence')
    const [before, highlighted, after] = evidenceParts(source, analysis.evidence)
    evidence.append(before)
    if (highlighted) evidence.append(element(document, 'mark', highlighted))
    evidence.append(after)
    const details = element(document, 'details')
    details.open = true
    details.append(element(document, 'summary', 'Review scanned text'), evidence)
    const controls = element(document, 'div', undefined, 'actions')
    const save = button('Save finding locally', () => {
      save.disabled = true
      void actions.save().then(() => { notice.textContent = 'Finding saved in extension storage.' }, () => {
        notice.textContent = 'Could not save the finding. Try again.'; save.disabled = false
      })
    })
    const draft = element(document, 'details')
    const text = element(document, 'textarea')
    text.readOnly = true
    text.rows = 8
    text.value = reportDraft(analysis)
    text.setAttribute('aria-label', 'Draft report for manual review')
    draft.append(element(document, 'summary', 'Prepare a report draft'), element(document, 'p', 'Review the draft and copy only what you choose to share. The reporting form opens without this draft or any page data.', 'muted'), text,
      button('Open private reporting form', () => { void actions.openReports().catch(() => { notice.textContent = 'Could not open the reporting form. Check your workspace address.' }) }, 'secondary'))
    const handoff = element(document, 'details')
    const transfer = element(document, 'textarea')
    transfer.readOnly = true
    transfer.rows = 5
    transfer.value = source
    transfer.setAttribute('aria-label', 'Redacted text for manual copy and paste')
    const open = button('Open student scanner', () => {
      void actions.openWorkspace().catch(() => { notice.textContent = 'Could not open the workspace. Check its address in the extension popup.' })
    }, 'secondary')
    handoff.append(element(document, 'summary', 'Manual workspace handoff'), element(document, 'p', 'Review the text below. Only copy and paste it into the website if you explicitly choose to share it. Opening the workspace sends no scan data.', 'muted'), transfer, open)
    controls.append(save)
    body.replaceChildren(
      element(document, 'h3', findingLabels[analysis.kind]),
      element(document, 'p', analysis.explanation),
      element(document, 'p', analysis.evidence ? `Highlighted excerpt · UTF-16 ${analysis.evidence.start}–${analysis.evidence.end} (end exclusive) in the scanned text.` : 'There is no matching evidence span.', 'muted'),
      element(document, 'p', 'A text finding does not verify an employer or recruiter.', 'muted'),
      ...(limited ? [element(document, 'p', 'Scan limit reached. To review more precisely, select a shorter excerpt.', 'muted')] : []),
      details, controls, draft, handoff,
    )
  }

  return {
    progress,
    announce: (text: string) => { notice.textContent = text },
    message,
    renderResult,
    cancelControl: (cancel: () => void) => body.replaceChildren(button('Cancel scan', cancel, 'secondary')),
    focus: () => close.focus({ preventScroll: true }),
    remove: () => { const focused = document.activeElement === host; host.remove(); if (focused && previous?.isConnected) previous.focus({ preventScroll: true }) },
  }
}
