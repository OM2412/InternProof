import tokens from '../../web/src/styles/tokens.css?raw'
import styles from './overlay.css?raw'
import { browser } from './browser.ts'
import { evidenceParts } from './analyzer-adapter.ts'
import type { OpportunityAnalysis } from './analyzer-adapter.ts'
import { calculateInsights } from './insights.ts'
import { analyzeResumeMatch, readResumeFile } from './resume-match.ts'
import { createStorage, maximumResumeLength } from './storage.ts'
import { element, evidenceSnippet, extractDisplayDetails, findingMeta, reportDraft } from './view.ts'

type Stage = 'extraction' | 'analysis' | 'evidence' | 'completion'
type TabId = 'overview' | 'resume' | 'actions'
const stages: Record<Stage, string> = {
  extraction: '1. Extract',
  analysis: '2. Analyze',
  evidence: '3. Evidence',
  completion: '4. Done',
}
const svgNamespace = 'http://www.w3.org/2000/svg'

function createShieldIcon(document: Document): SVGSVGElement {
  const svg = document.createElementNS(svgNamespace, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('aria-hidden', 'true')
  const shield = document.createElementNS(svgNamespace, 'path')
  shield.setAttribute('d', 'M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z')
  const check = document.createElementNS(svgNamespace, 'path')
  check.setAttribute('d', 'M9 12l2 2 4-4')
  svg.append(shield, check)
  return svg
}

function svgElement(document: Document, tag: string): SVGElement {
  return document.createElementNS(svgNamespace, tag)
}

function messageTone(title: string): 'error' | 'neutral' {
  return /error|failed|could not|unsupported|restricted/iu.test(title) ? 'error' : 'neutral'
}

function createSignalChart(document: Document, signals: ReturnType<typeof calculateInsights>): SVGSVGElement {
  const svg = document.createElementNS(svgNamespace, 'svg')
  svg.setAttribute('viewBox', '0 0 360 160')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'Text-based signals, not probabilities or an employer verification')
  svg.setAttribute('class', 'signal-chart')

  signals.forEach((signal, index) => {
    const y = 12 + index * 38
    const label = svgElement(document, 'text')
    label.setAttribute('x', '2')
    label.setAttribute('y', String(y + 12))
    label.setAttribute('class', 'chart-label')
    label.textContent = signal.label
    const track = svgElement(document, 'rect')
    track.setAttribute('x', '193')
    track.setAttribute('y', String(y + 3))
    track.setAttribute('width', '124')
    track.setAttribute('height', '12')
    track.setAttribute('rx', '6')
    track.setAttribute('class', 'chart-track')
    const bar = svgElement(document, 'rect')
    bar.setAttribute('x', '193')
    bar.setAttribute('y', String(y + 3))
    bar.setAttribute('width', String(124 * signal.score / 100))
    bar.setAttribute('height', '12')
    bar.setAttribute('rx', '6')
    bar.setAttribute('class', 'chart-bar')
    const score = svgElement(document, 'text')
    score.setAttribute('x', '326')
    score.setAttribute('y', String(y + 13))
    score.setAttribute('class', 'chart-score')
    score.textContent = `${signal.score}`
    svg.append(label, track, bar, score)
  })
  return svg
}

function createResumeGauge(document: Document, score: number): SVGSVGElement {
  const svg = document.createElementNS(svgNamespace, 'svg')
  svg.setAttribute('viewBox', '0 0 132 132')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', `${score}% local resume-to-listing keyword alignment; not a hiring probability`)
  svg.setAttribute('class', 'resume-gauge')
  const background = svgElement(document, 'circle')
  background.setAttribute('cx', '66')
  background.setAttribute('cy', '66')
  background.setAttribute('r', '48')
  background.setAttribute('class', 'gauge-track')
  const foreground = svgElement(document, 'circle')
  foreground.setAttribute('cx', '66')
  foreground.setAttribute('cy', '66')
  foreground.setAttribute('r', '48')
  foreground.setAttribute('class', 'gauge-value')
  foreground.setAttribute('stroke-dasharray', String(2 * Math.PI * 48))
  foreground.setAttribute('stroke-dashoffset', String(2 * Math.PI * 48 * (1 - score / 100)))
  foreground.setAttribute('transform', 'rotate(-90 66 66)')
  const value = svgElement(document, 'text')
  value.setAttribute('x', '66')
  value.setAttribute('y', '62')
  value.setAttribute('class', 'gauge-number')
  value.textContent = `${score}%`
  const caption = svgElement(document, 'text')
  caption.setAttribute('x', '66')
  caption.setAttribute('y', '80')
  caption.setAttribute('class', 'gauge-caption')
  caption.textContent = 'ALIGNMENT'
  svg.append(background, foreground, value, caption)
  return svg
}

function createCategoryChart(document: Document, categories: ReturnType<typeof analyzeResumeMatch>['categories']): SVGSVGElement {
  const svg = document.createElementNS(svgNamespace, 'svg')
  const height = categories.length * 38 + 4
  svg.setAttribute('viewBox', `0 0 340 ${height}`)
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'Resume keyword alignment by category')
  svg.setAttribute('class', 'category-chart')
  categories.forEach((category, index) => {
    const y = index * 38 + 8
    const label = svgElement(document, 'text')
    label.setAttribute('x', '2')
    label.setAttribute('y', String(y + 12))
    label.setAttribute('class', 'chart-label')
    label.textContent = category.label
    const track = svgElement(document, 'rect')
    track.setAttribute('x', '164')
    track.setAttribute('y', String(y + 3))
    track.setAttribute('width', '126')
    track.setAttribute('height', '12')
    track.setAttribute('rx', '6')
    track.setAttribute('class', 'chart-track')
    const bar = svgElement(document, 'rect')
    bar.setAttribute('x', '164')
    bar.setAttribute('y', String(y + 3))
    bar.setAttribute('width', String(126 * category.score / 100))
    bar.setAttribute('height', '12')
    bar.setAttribute('rx', '6')
    bar.setAttribute('class', 'chart-bar')
    const score = svgElement(document, 'text')
    score.setAttribute('x', '299')
    score.setAttribute('y', String(y + 13))
    score.setAttribute('class', 'chart-score')
    score.textContent = `${category.score}%`
    svg.append(label, track, bar, score)
  })
  return svg
}

function chipList(document: Document, values: readonly string[], tone: 'matched' | 'missing', emptyText: string): HTMLElement {
  const list = element(document, 'ul', undefined, `chip-list ${tone}`)
  if (!values.length) {
    list.append(element(document, 'li', emptyText, 'chip-empty'))
    return list
  }
  for (const value of values) list.append(element(document, 'li', value, 'skill-chip'))
  return list
}

export function createOverlay(document: Document, dismiss: () => void) {
  const previous = document.activeElement as HTMLElement | null
  const host = document.createElement('div')
  host.setAttribute('data-internproof-preview', '')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`${tokens.replace(':root', ':host')}\n${styles}`)
  root.adoptedStyleSheets = [sheet]

  const backdrop = element(document, 'div', undefined, 'scan-backdrop')
  backdrop.hidden = true
  backdrop.append(element(document, 'div', undefined, 'scan-beam'))

  const targetFrame = element(document, 'div', undefined, 'scan-target-frame')
  targetFrame.setAttribute('aria-hidden', 'true')
  targetFrame.hidden = true

  const scanHud = element(document, 'section', undefined, 'scan-hud')
  scanHud.setAttribute('aria-label', 'Local scan progress')
  scanHud.hidden = true
  const scanStatus = element(document, 'p', 'Locating active job listing...', 'scan-status')
  scanStatus.setAttribute('role', 'status')
  scanStatus.setAttribute('aria-live', 'polite')
  const scanProgressTrack = element(document, 'div', undefined, 'scan-progress-track')
  scanProgressTrack.setAttribute('aria-hidden', 'true')
  scanProgressTrack.append(element(document, 'div', undefined, 'scan-progress-fill'))
  scanHud.append(scanStatus, scanProgressTrack)

  const panel = element(document, 'aside', undefined, 'scan-panel')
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

  function button(text: string, click: () => void, variant = 'primary') {
    const control = element(document, 'button', text, variant)
    control.type = 'button'
    control.addEventListener('click', click)
    return control
  }

  const close = button('Dismiss', dismiss, 'secondary btn-close')
  close.setAttribute('aria-label', 'Dismiss panel')
  header.append(brandGroup, close)

  function finishScanAnimation() {
    if (window) for (const timer of scanTimers) window.clearTimeout(timer)
    scanTimers = []
    detachTargetListeners()
    backdrop.classList.remove('is-scanning')
    backdrop.hidden = true
    scanHud.hidden = true
    targetFrame.hidden = true
    const fill = scanProgressTrack.firstElementChild as HTMLElement | null
    if (fill) fill.style.width = '100%'
    const resume = scanResolve
    scanResolve = null
    resume?.()
  }

  const window = document.defaultView
  let scanTimers: number[] = []
  let scanResolve: (() => void) | null = null
  let scanTarget: Element | null = null
  let targetListenersAttached = false

  function attachTargetListeners() {
    if (!window || !scanTarget || targetListenersAttached) return
    window.addEventListener('resize', updateTargetFrame)
    window.addEventListener('scroll', updateTargetFrame, { passive: true, capture: true })
    targetListenersAttached = true
  }

  function detachTargetListeners() {
    if (!window || !targetListenersAttached) return
    window.removeEventListener('resize', updateTargetFrame)
    window.removeEventListener('scroll', updateTargetFrame, true)
    targetListenersAttached = false
  }

  function updateTargetFrame() {
    if (!window || backdrop.hidden || !scanTarget?.isConnected) {
      targetFrame.hidden = true
      return
    }
    const rect = scanTarget.getBoundingClientRect()
    const left = Math.max(0, rect.left)
    const top = Math.max(0, rect.top)
    const right = Math.min(window.innerWidth, rect.right)
    const bottom = Math.min(window.innerHeight, rect.bottom)
    if (right <= left || bottom <= top) {
      targetFrame.hidden = true
      return
    }
    targetFrame.style.left = `${left}px`
    targetFrame.style.top = `${top}px`
    targetFrame.style.width = `${right - left}px`
    targetFrame.style.height = `${bottom - top}px`
    targetFrame.hidden = false
  }

  function setScanTarget(target: Element | null) {
    scanTarget = target
    if (target && !backdrop.hidden) attachTargetListeners()
    else detachTargetListeners()
    updateTargetFrame()
  }

  function startScanAnimation(): Promise<void> {
    const testMode = (globalThis as typeof globalThis & { __internProofTestMode?: boolean }).__internProofTestMode === true
    const view = window
    if (testMode || !view || view.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve()
    finishScanAnimation()
    const fill = scanProgressTrack.firstElementChild as HTMLElement | null
    if (fill) fill.style.width = ''
    backdrop.hidden = false
    backdrop.classList.add('is-scanning')
    scanHud.hidden = false
    scanStatus.textContent = 'Locating active job listing...'
    updateTargetFrame()
    attachTargetListeners()
    const statuses: ReadonlyArray<readonly [number, string]> = [
      [1300, 'Filtering sidebars, ads & promos...'],
      [2600, 'Analyzing payment & wording signals locally...'],
      [3900, 'Verifying UTF-16 evidence spans...'],
    ]
    return new Promise((resolve) => {
      scanResolve = resolve
      for (const [delay, status] of statuses) scanTimers.push(view.setTimeout(() => { scanStatus.textContent = status }, delay))
      scanTimers.push(view.setTimeout(finishScanAnimation, 5000))
    })
  }

  scanHud.append(button('Skip', finishScanAnimation, 'secondary scan-skip'))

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

  const tabList = element(document, 'div', undefined, 'result-tabs')
  tabList.setAttribute('role', 'tablist')
  tabList.setAttribute('aria-label', 'Scan result sections')
  const tabDefinitions: ReadonlyArray<{ id: TabId; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'resume', label: 'Resume Match' },
    { id: 'actions', label: 'Actions & Full Text' },
  ]
  const tabPanels = tabDefinitions.map(({ id, label: tabLabel }, index) => {
    const tab = button(tabLabel, () => selectTab(index), 'result-tab')
    tab.id = `internproof-tab-${id}`
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-selected', String(index === 0))
    tab.setAttribute('aria-controls', `internproof-panel-${id}`)
    tab.tabIndex = index === 0 ? 0 : -1
    const panelBody = element(document, 'div', undefined, 'stack')
    panelBody.id = `internproof-panel-${id}`
    panelBody.setAttribute('role', 'tabpanel')
    panelBody.setAttribute('aria-labelledby', tab.id)
    panelBody.tabIndex = 0
    panelBody.hidden = index !== 0
    tabList.append(tab)
    return { id, tab, panel: panelBody }
  })
  tabList.hidden = true

  function selectTab(index: number, moveFocus = false) {
    tabPanels.forEach(({ tab, panel }, current) => {
      const active = current === index
      tab.setAttribute('aria-selected', String(active))
      tab.tabIndex = active ? 0 : -1
      panel.hidden = !active
      if (active && moveFocus) tab.focus()
    })
  }

  tabPanels.forEach(({ tab }, index) => {
    tab.addEventListener('keydown', (event) => {
      const keyboard = event as KeyboardEvent
      if (keyboard.key === 'ArrowRight' || keyboard.key === 'ArrowLeft') {
        keyboard.preventDefault()
        const next = keyboard.key === 'ArrowRight'
          ? (index + 1) % tabPanels.length
          : (index + tabPanels.length - 1) % tabPanels.length
        selectTab(next, true)
      }
    })
  })

  scroll.append(timeline, notice, tabList, ...tabPanels.map(({ panel }) => panel))
  panel.append(header, scroll)
  root.append(backdrop, targetFrame, scanHud, panel)
  root.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Escape') {
      event.stopPropagation()
      dismiss()
    }
  })
  document.documentElement.append(host)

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
    finishScanAnimation()
    timeline.dataset.complete = 'true'
    tabList.hidden = true
    selectTab(0)
    const overview = tabPanels[0]!.panel
    const card = element(document, 'section', undefined, 'card verdict-card')
    const tone = messageTone(heading)
    card.dataset.tone = tone
    const pill = element(document, 'span', tone === 'error' ? 'Unavailable' : 'Notice', 'pill')
    card.append(pill, element(document, 'h3', heading), element(document, 'p', text, 'muted'))
    overview.replaceChildren(card)
  }

  function renderResult(source: string, analysis: OpportunityAnalysis, limited: boolean, actions: {
    save: () => Promise<void>
    openWorkspace: () => Promise<void>
    openReports: () => Promise<void>
  }, scopeLabel?: string) {
    finishScanAnimation()
    tabList.hidden = false
    selectTab(0)
    const overview = tabPanels[0]!.panel
    const resumePanel = tabPanels[1]!.panel
    const actionsPanel = tabPanels[2]!.panel
    const meta = findingMeta[analysis.kind]
    const details = extractDisplayDetails(source, analysis)
    const signals = calculateInsights(source, analysis.kind, document.location.hostname)

    const verdictCard = element(document, 'section', undefined, 'card verdict-card')
    verdictCard.dataset.tone = meta.tone
    const top = element(document, 'div', undefined, 'verdict-top')
    top.append(element(document, 'span', meta.label, 'pill'))
    verdictCard.append(top)
    if (scopeLabel) verdictCard.append(element(document, 'p', scopeLabel, 'scope-label'))
    verdictCard.append(element(document, 'h3', meta.summary), element(document, 'p', analysis.explanation, 'explanation'))

    const insightCard = element(document, 'section', undefined, 'card')
    insightCard.append(
      element(document, 'span', 'Visual Signal Breakdown', 'card-label'),
      createSignalChart(document, signals),
      element(document, 'p', 'Signals describe wording and domain recognition only; they are not probabilities, endorsements, or employer verification.', 'muted'),
    )

    const snippet = evidenceSnippet(source, analysis.evidence)
    const evidenceCard = element(document, 'section', undefined, 'card evidence-card')
    const evHeader = element(document, 'div', undefined, 'card-header')
    evHeader.append(
      element(document, 'span', 'Highlighted evidence', 'card-label'),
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
    evidenceBox.setAttribute('aria-label', 'Compact scanned text excerpt with highlighted evidence')
    if (analysis.evidence && snippet.evidenceStart !== null && snippet.evidenceEnd !== null) {
      const [before, highlighted, after] = evidenceParts(snippet.text, {
        text: analysis.evidence.text,
        start: snippet.evidenceStart,
        end: snippet.evidenceEnd,
      })
      if (snippet.leadingEllipsis) evidenceBox.append(document.createTextNode('…'))
      evidenceBox.append(document.createTextNode(before), element(document, 'mark', highlighted), document.createTextNode(after))
      if (snippet.trailingEllipsis) evidenceBox.append(document.createTextNode('…'))
    } else {
      evidenceBox.textContent = 'No exact evidence span was identified in the scanned wording.'
    }
    evidenceCard.append(evHeader, evidenceBox)

    const detectedEntries = [
      details.amount ? { label: 'Amount', value: details.amount } : null,
      details.purpose ? { label: 'Purpose', value: details.purpose } : null,
      details.method ? { label: 'Method', value: details.method } : null,
    ].filter((entry): entry is { label: string; value: string } => entry !== null)
    const detailCard = element(document, 'section', undefined, 'card')
    detailCard.append(element(document, 'span', 'Explicitly detected details', 'card-label'))
    if (detectedEntries.length) {
      const pills = element(document, 'div', undefined, 'detail-pills')
      for (const entry of detectedEntries) {
        const pill = element(document, 'span', `${entry.label}: ${entry.value}`, 'detail-pill')
        pills.append(pill)
      }
      detailCard.append(pills)
    } else {
      detailCard.append(element(document, 'p', 'No amount, purpose, or payment method was explicitly found in the matched excerpt.', 'muted'))
    }

    const limitations = element(document, 'p', 'This describes text only; it does not verify an employer or guarantee an opportunity.', 'muted limitation-line')
    if (limited) limitations.append(document.createTextNode(' The scan limit was reached; a shorter selection may be easier to review.'))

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
    overview.replaceChildren(verdictCard, insightCard, evidenceCard, detailCard, limitations, save)

    renderResumePanel(resumePanel, source)
    renderActionsPanel(actionsPanel, source, analysis, actions)
  }

  function renderResumePanel(panelBody: HTMLElement, listing: string) {
    const storage = createStorage(browser.storage.local)
    const form = element(document, 'div', undefined, 'stack')
    const fileLabel = element(document, 'label', 'Choose a .txt, .md, or text-based .pdf')
    const fileInput = element(document, 'input')
    fileInput.type = 'file'
    fileInput.accept = '.txt,.md,.pdf,text/plain,text/markdown,application/pdf'
    fileInput.setAttribute('aria-label', 'Select a local resume file')
    fileLabel.append(fileInput)

    const resumeLabel = element(document, 'label', 'Or paste resume text')
    const resumeInput = element(document, 'textarea')
    resumeInput.maxLength = maximumResumeLength
    resumeInput.rows = 8
    resumeInput.placeholder = 'Paste resume text here. It stays in this browser’s extension storage when you save it.'
    resumeInput.setAttribute('aria-label', 'Resume text stored only in local extension storage')
    resumeLabel.append(resumeInput)

    const controls = element(document, 'div', undefined, 'actions')
    const saveResume = button('Save resume locally', () => {
      const text = resumeInput.value
      if (text.length > maximumResumeLength) {
        status.textContent = 'Resume text exceeds the 30,000 character local limit.'
        return
      }
      saveResume.disabled = true
      void storage.setResumeText(text).then(() => {
        status.textContent = 'Resume saved only in local extension storage.'
        renderMatch(text)
      }, () => {
        status.textContent = 'Could not save the resume locally.'
      }).finally(() => { saveResume.disabled = false })
    })
    const clearResume = button('Delete saved resume', () => {
      clearResume.disabled = true
      void storage.clearResumeText().then(() => {
        resumeInput.value = ''
        matchOutput.replaceChildren()
        status.textContent = 'Saved resume deleted from local extension storage.'
      }, () => {
        status.textContent = 'Could not delete the saved resume.'
      }).finally(() => { clearResume.disabled = false })
    }, 'secondary')
    controls.append(saveResume, clearResume)

    const status = element(document, 'p', 'Resume text is compared locally and is never sent to the API.', 'status-line')
    status.setAttribute('role', 'status')
    const matchOutput = element(document, 'div', undefined, 'stack')
    const privacyNote = element(document, 'p', 'Scanned PDFs do not contain selectable text. If extraction finds no readable text, paste selectable text from your PDF instead.', 'muted')
    form.append(fileLabel, resumeLabel, controls, status, privacyNote, matchOutput)
    const intro = element(document, 'section', undefined, 'card resume-intro')
    intro.append(
      element(document, 'h3', 'Resume Match · 100% local'),
      element(document, 'p', 'Compare detected listing keywords with your resume. This is local text alignment, not a hiring probability.', 'muted'),
    )
    panelBody.replaceChildren(intro, form)

    function renderMatch(text: string) {
      matchOutput.replaceChildren()
      if (!text.trim()) return
      const result = analyzeResumeMatch(listing, text)
      const scoreCard = element(document, 'section', undefined, 'card match-score-card')
      scoreCard.append(
        createResumeGauge(document, result.score),
        element(document, 'p', result.matchedSkills.length + result.missingSkills.length
          ? `${result.matchedSkills.length} of ${result.matchedSkills.length + result.missingSkills.length} detected listing keywords appear in the resume.`
          : 'No supported role, skill, or tool keywords were detected in this listing.', 'muted'),
      )
      const categoryCard = element(document, 'section', undefined, 'card')
      categoryCard.append(element(document, 'span', 'Category Breakdown', 'card-label'), createCategoryChart(document, result.categories))
      const skillsCard = element(document, 'section', undefined, 'card')
      skillsCard.append(element(document, 'span', 'Matched Skills', 'card-label'), chipList(document, result.matchedSkills, 'matched', 'No matched keywords detected.'))
      skillsCard.append(element(document, 'span', 'Missing / Gap Skills', 'card-label'), chipList(document, result.missingSkills, 'missing', 'No keyword gaps detected.'))
      const suggestionCard = element(document, 'section', undefined, 'card')
      suggestionCard.append(element(document, 'span', 'Resume Improvement Suggestions', 'card-label'))
      const suggestions = element(document, 'ol', undefined, 'suggestion-list')
      for (const suggestion of result.suggestions) suggestions.append(element(document, 'li', suggestion))
      suggestionCard.append(suggestions)
      matchOutput.append(scoreCard, categoryCard, skillsCard, suggestionCard)
    }

    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0]
      if (!file) return
      status.textContent = 'Reading the selected file locally…'
      void readResumeFile(file).then((text) => {
        resumeInput.value = text
        status.textContent = 'File text loaded locally. Save it to keep it in extension storage.'
        renderMatch(text)
      }, (error: unknown) => {
        status.textContent = error instanceof Error ? error.message : 'Could not read the selected file.'
      })
    })
    resumeInput.addEventListener('input', () => renderMatch(resumeInput.value))
    void storage.getResumeText().then((text) => {
      if (!text) return
      resumeInput.value = text
      status.textContent = 'Loaded saved resume from this browser’s extension storage.'
      renderMatch(text)
    }, () => {
      status.textContent = 'Could not access local resume storage; you can still paste text for this session.'
    })
  }

  function renderActionsPanel(panelBody: HTMLElement, source: string, analysis: OpportunityAnalysis, actions: {
    openWorkspace: () => Promise<void>
    openReports: () => Promise<void>
  }) {
    const actionCard = element(document, 'section', undefined, 'card')
    actionCard.append(
      element(document, 'span', 'Continue in the student workspace', 'card-label'),
      element(document, 'p', 'Open the live workspace or reporting form. No scanned text is sent automatically.', 'muted'),
    )
    actionCard.append(
      button('Open student scanner', () => {
        void actions.openWorkspace().catch(() => { notice.textContent = 'Could not open the workspace. Check the saved workspace address.' })
      }, 'primary-wide'),
      button('Open private reporting form', () => {
        void actions.openReports().catch(() => { notice.textContent = 'Could not open the reporting form. Check the saved workspace address.' })
      }, 'secondary'),
    )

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
    )
    draft.append(element(document, 'summary', 'Prepare a report draft'), draftBody)

    const fullText = element(document, 'details', undefined, 'card')
    const fullTextBody = element(document, 'div', undefined, 'disclosure-body')
    const fullTextArea = element(document, 'textarea')
    fullTextArea.readOnly = true
    fullTextArea.rows = 10
    fullTextArea.value = source
    fullTextArea.setAttribute('aria-label', 'Full redacted text from this scan')
    fullTextBody.append(
      element(document, 'p', 'This is the redacted text used for this local scan. It remains collapsed until you choose to inspect it.', 'muted'),
      fullTextArea,
    )
    fullText.append(element(document, 'summary', 'Inspect full redacted text'), fullTextBody)
    panelBody.replaceChildren(actionCard, draft, fullText)
  }

  function cancelControl(cancel: () => void) {
    const card = element(document, 'section', undefined, 'card loading-card')
    card.append(
      element(document, 'p', 'Scanning text locally in this tab…', 'muted'),
      button('Cancel scan', cancel, 'secondary'),
    )
    tabPanels[0]!.panel.replaceChildren(card)
  }

  return {
    progress,
    startScanAnimation,
    setScanTarget,
    finishScanAnimation,
    announce: (text: string) => { notice.textContent = text },
    message,
    renderResult,
    cancelControl,
    focus: () => close.focus({ preventScroll: true }),
    remove: () => {
      finishScanAnimation()
      const focused = document.activeElement === host
      host.remove()
      if (focused && previous?.isConnected) previous.focus({ preventScroll: true })
    },
  }
}
