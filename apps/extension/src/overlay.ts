import tokens from '../../web/src/styles/tokens.css?raw'
import styles from './overlay.css?raw'
import { evidenceParts } from './analyzer-adapter.ts'
import type { OpportunityAnalysis } from './analyzer-adapter.ts'
import { element, extractDisplayDetails, findingMeta, reportDraft } from './view.ts'

type Stage = 'extraction' | 'analysis' | 'evidence' | 'completion'
const stages: Record<Stage, string> = {
  extraction: '1. Extract',
  analysis: '2. Analyze',
  evidence: '3. Evidence',
  completion: '4. Done',
}

function createShieldIcon(document: Document): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('aria-hidden', 'true')
  const shield = document.createElementNS(ns, 'path')
  shield.setAttribute('d', 'M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z')
  const check = document.createElementNS(ns, 'path')
  check.setAttribute('d', 'M9 12l2 2 4-4')
  svg.append(shield, check)
  return svg
}

function messageTone(title: string): 'error' | 'neutral' {
  return /error|failed|could not|unsupported|restricted/iu.test(title) ? 'error' : 'neutral'
}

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
  const brandGroup = element(document, 'div', undefined, 'brand-group')
  const mark = element(document, 'div', undefined, 'brand-mark')
  mark.append(createShieldIcon(document))
  const titles = element(document, 'div', undefined, 'brand-titles')
  const label = element(document, 'p', 'InternProof · Local scan', 'eyebrow')
  const title = element(document, 'h2', 'Opportunity check')
  title.id = 'internproof-title'
  titles.append(label, title)
  brandGroup.append(mark, titles)
  const close = button('Dismiss', dismiss, 'secondary btn-close')
  close.setAttribute('aria-label', 'Dismiss panel')
  header.append(brandGroup, close)

  const scroll = element(document, 'div', undefined, 'panel-scroll')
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
  scroll.append(timeline, notice, body)
  panel.append(header, scroll)
  root.append(panel)

  root.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Escape') {
      event.stopPropagation()
      dismiss()
    }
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
    timeline.dataset.complete = String(stage === 'completion')
    steps.forEach(({ step }, index) => {
      step.classList.toggle('done', index < current || stage === 'completion')
      if (index === current) step.setAttribute('aria-current', 'step')
      else step.removeAttribute('aria-current')
    })
    notice.textContent = text
  }

  function message(heading: string, text: string) {
    timeline.dataset.complete = 'true'
    const card = element(document, 'section', undefined, 'card verdict-card')
    const tone = messageTone(heading)
    card.dataset.tone = tone
    const pill = element(document, 'span', tone === 'error' ? 'Unavailable' : 'Notice', 'pill')
    card.append(pill, element(document, 'h3', heading), element(document, 'p', text, 'muted'))
    body.replaceChildren(card)
  }

  function renderResult(source: string, analysis: OpportunityAnalysis, limited: boolean, actions: {
    save: () => Promise<void>
    openWorkspace: () => Promise<void>
    openReports: () => Promise<void>
  }) {
    const meta = findingMeta[analysis.kind]
    const details = extractDisplayDetails(source, analysis)

    const verdictCard = element(document, 'section', undefined, 'card verdict-card')
    verdictCard.dataset.tone = meta.tone
    const top = element(document, 'div', undefined, 'verdict-top')
    top.append(element(document, 'span', meta.label, 'pill'))
    verdictCard.append(
      top,
      element(document, 'h3', meta.summary),
      element(document, 'p', analysis.explanation, 'explanation'),
    )

    const evidenceCard = element(document, 'section', undefined, 'card evidence-card')
    const evHeader = element(document, 'div', undefined, 'card-header')
    evHeader.append(
      element(document, 'span', 'Exact wording & highlight', 'card-label'),
      element(
        document,
        'span',
        analysis.evidence ? `UTF-16 ${analysis.evidence.start}–${analysis.evidence.end}` : 'No span matched',
        'offset-tag',
      ),
    )
    const evidenceBox = element(document, 'div', undefined, 'evidence')
    evidenceBox.dataset.tone = meta.tone
    evidenceBox.dir = 'auto'
    evidenceBox.tabIndex = 0
    evidenceBox.setAttribute('role', 'region')
    evidenceBox.setAttribute('aria-label', 'Scanned text and highlighted evidence')
    const [before, highlighted, after] = evidenceParts(source, analysis.evidence)
    evidenceBox.append(before)
    if (highlighted) evidenceBox.append(element(document, 'mark', highlighted))
    evidenceBox.append(after)
    evidenceCard.append(evHeader, evidenceBox)

    const detectedEntries = [
      details.amount ? { label: 'Amount', value: details.amount } : null,
      details.purpose ? { label: 'Stated purpose', value: details.purpose } : null,
      details.method ? { label: 'Payment method', value: details.method } : null,
    ].filter((entry): entry is { label: string; value: string } => entry !== null)

    const detailSection = detectedEntries.length > 0 ? (() => {
      const card = element(document, 'section', undefined, 'card')
      card.append(element(document, 'span', 'Explicitly detected in text', 'card-label'))
      const list = element(document, 'dl', undefined, 'details-grid')
      for (const entry of detectedEntries) {
        const item = element(document, 'div', undefined, 'detail-item')
        item.append(element(document, 'dt', entry.label), element(document, 'dd', entry.value))
        list.append(item)
      }
      card.append(list)
      return card
    })() : null

    const limitations = element(document, 'section', undefined, 'limitation-card')
    limitations.append(
      element(document, 'span', 'Important limitations', 'card-label'),
      element(document, 'p', 'Describes only what this text says. It does not verify the employer, prove fraud, or guarantee that an opportunity is genuine.', 'muted'),
    )
    if (limited) {
      limitations.append(element(document, 'p', 'Scan limit reached. Select a shorter excerpt for more precise review.', 'limit-note'))
    }

    const controls = element(document, 'div', undefined, 'actions')
    const save = button('Save finding locally', () => {
      save.disabled = true
      save.textContent = 'Saving…'
      void actions.save().then(() => {
        save.textContent = 'Saved locally'
        notice.textContent = 'Finding saved in local extension storage.'
      }, () => {
        save.textContent = 'Save finding locally'
        save.disabled = false
        notice.textContent = 'Could not save the finding. Try again.'
      })
    }, 'primary-wide')
    controls.append(save)

    const draft = element(document, 'details', undefined, 'card')
    const draftBody = element(document, 'div', undefined, 'disclosure-body')
    const draftText = element(document, 'textarea')
    draftText.readOnly = true
    draftText.rows = 7
    draftText.value = reportDraft(analysis)
    draftText.setAttribute('aria-label', 'Draft report for manual review')
    draftBody.append(
      element(document, 'p', 'Review and copy only what you choose to share. Opening the reporting form sends no page data or draft text.', 'muted'),
      draftText,
      button('Open private reporting form', () => {
        void actions.openReports().catch(() => {
          notice.textContent = 'Could not open the reporting form. Check your workspace address.'
        })
      }, 'secondary'),
    )
    draft.append(element(document, 'summary', 'Prepare a report draft'), draftBody)

    const handoff = element(document, 'details', undefined, 'card')
    const handoffBody = element(document, 'div', undefined, 'disclosure-body')
    const transfer = element(document, 'textarea')
    transfer.readOnly = true
    transfer.rows = 5
    transfer.value = source
    transfer.setAttribute('aria-label', 'Redacted text for manual copy and paste')
    handoffBody.append(
      element(document, 'p', 'Review the redacted excerpt below and paste it manually into the student scanner if you choose. Opening the workspace sends nothing automatically.', 'muted'),
      transfer,
      button('Open student scanner', () => {
        void actions.openWorkspace().catch(() => {
          notice.textContent = 'Could not open the workspace. Check its address in the extension popup.'
        })
      }, 'secondary'),
    )
    handoff.append(element(document, 'summary', 'Manual workspace handoff'), handoffBody)

    body.replaceChildren(
      verdictCard,
      evidenceCard,
      ...(detailSection ? [detailSection] : []),
      limitations,
      controls,
      draft,
      handoff,
    )
  }

  return {
    progress,
    announce: (text: string) => { notice.textContent = text },
    message,
    renderResult,
    cancelControl: (cancel: () => void) => {
      const card = element(document, 'section', undefined, 'card loading-card')
      card.append(
        element(document, 'p', 'Scanning text locally in this tab…', 'muted'),
        button('Cancel scan', cancel, 'secondary'),
      )
      body.replaceChildren(card)
    },
    focus: () => close.focus({ preventScroll: true }),
    remove: () => {
      const focused = document.activeElement === host
      host.remove()
      if (focused && previous?.isConnected) previous.focus({ preventScroll: true })
    },
  }
}
