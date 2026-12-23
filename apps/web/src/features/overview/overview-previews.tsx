import { useId, useState } from 'react'
import { Button } from '../../shared/ui/controls'
import { Badge } from '../../shared/ui/feedback'
import { Icon } from '../../shared/ui/icon'
import { Tabs } from '../../shared/ui/tabs'

const campaigns = [
  { title: 'The paid onboarding offer', channel: 'Email offer', signal: 'Upfront payment', quote: 'Pay the refundable training deposit today to confirm your seat.', reason: 'Verify the request through a contact listed on the employer’s official site.' },
  { title: 'The lookalike recruiter', channel: 'Direct message', signal: 'Unverified sender', quote: 'Continue your application at our new careers address.', reason: 'Compare this address with the employer’s published domain.' },
  { title: 'The instant shortlist', channel: 'Campus group post', signal: 'Early ID request', quote: 'Share your government ID in this chat to move straight to the final round.', reason: 'Check who collects your ID and why before sharing.' },
] as const

export function RecruitmentWatch() {
  const [index, setIndex] = useState(0)
  const id = useId()
  const campaign = campaigns[index] ?? campaigns[0]

  function step(direction: number) {
    setIndex((current) => (current + direction + campaigns.length) % campaigns.length)
  }

  return (
    <div className="preview-frame watch-preview" role="group" aria-roledescription="carousel" aria-label="Fictional recruitment campaigns">
      <div className="preview-bar"><span><Icon name="layers" size={17} /> Evidence desk</span><Badge>Demonstration data</Badge></div>
      <div id={id} className="watch-preview__current" aria-live="polite" aria-atomic="true">
        <div key={campaign.title} className="watch-slide scene-in" role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${campaigns.length}`}>
          <div className="watch-slide__case"><p className="preview-kicker">Case {String(index + 1).padStart(2, '0')} / {campaign.channel}</p><h3>{campaign.title}</h3><Badge tone="warning">{campaign.signal}</Badge></div>
          <div className="watch-slide__evidence"><p className="preview-kicker">Fictional excerpt</p><blockquote>“{campaign.quote}”</blockquote><p>{campaign.reason}</p></div>
        </div>
      </div>
      <div className="watch-preview__controls">
        <span className="preview-kicker" aria-hidden="true">{String(index + 1).padStart(2, '0')} <span className="watch-divider" /> {String(campaigns.length).padStart(2, '0')}</span>
        <div className="preview-actions">
          <Button variant="secondary" className="icon-button watch-previous" aria-label="Previous campaign" aria-controls={id} onClick={() => step(-1)}><Icon name="arrow" size={18} /></Button>
          <Button variant="secondary" className="icon-button" aria-label="Next campaign" aria-controls={id} onClick={() => step(1)}><Icon name="arrow" size={18} /></Button>
        </div>
      </div>
    </div>
  )
}

type ReportState = 'Reviewed' | 'Pending' | 'Reported'
const reportGroups = [
  { state: 'Reviewed', tone: 'success', description: 'Reviewed evidence is not a safety verdict.' },
  { state: 'Pending', tone: 'warning', description: 'Awaiting review; no conclusion yet.' },
  { state: 'Reported', tone: 'danger', description: 'Example concern only; not a verified allegation or official complaint.' },
] as const
const reports: readonly { title: string; note: string; state: ReportState }[] = [
  { title: 'Training deposit message', note: 'The payment request was highlighted for follow-up.', state: 'Reviewed' },
  { title: 'Recruiter contact mismatch', note: 'The sender address is ready to compare with an official listing.', state: 'Pending' },
  { title: 'Campus listing copy', note: 'The archived post still needs a source comparison.', state: 'Pending' },
  { title: 'Early ID request', note: 'An example concern was logged for review.', state: 'Reported' },
]

export function ReportingPreview() {
  const [advanced, setAdvanced] = useState(false)

  function reportTab({ state, tone, description }: typeof reportGroups[number]) {
    const rows = reports.filter((report) => (advanced && report.title === 'Recruiter contact mismatch' ? 'Reviewed' : report.state) === state)
    return { id: state.toLowerCase(), label: state, content: (
      <div className="demo-panel">
        <p>{description}</p>
        <ul className="preview-list">{rows.map(({ title, note }) => <li key={title}><div><strong>{title}</strong><p>{advanced && title === 'Recruiter contact mismatch' ? 'The example comparison is complete; confirm the contact independently.' : note}</p></div><Badge tone={tone}>{state}</Badge></li>)}</ul>
      </div>
    ) }
  }

  return (
    <div className="preview-frame feature-tabs">
      <div className="preview-bar"><span><Icon name="grid" size={17} /> Report queue</span><Badge>Simulated feed</Badge></div>
      <Tabs label="Reporting categories" items={[reportTab(reportGroups[0]), reportTab(reportGroups[1]), reportTab(reportGroups[2])]} />
      <div className="preview-command">
        <Button variant="secondary" onClick={() => setAdvanced(!advanced)}>{advanced ? 'Reset sample feed' : 'Replay sample update'}</Button>
        <p role="status">{advanced ? 'Example update: Recruiter contact mismatch moved from Pending to Reviewed.' : 'Local simulation · No incoming reports'}</p>
      </div>
    </div>
  )
}

const extensionSteps = [
  { id: 'scan', label: 'Scan', title: 'Check the listing you’re reading', detail: 'A future page scan would identify wording that deserves a second look.', example: 'Sample signal: an upfront fee in an internship listing.', icon: 'shield' },
  { id: 'review', label: 'Review evidence', title: 'Read the passage in context', detail: 'Inspect the original wording and see which details led to the flag.', example: 'Example excerpt: “Pay the deposit to reserve your interview.”', icon: 'file' },
  { id: 'report', label: 'Report', title: 'Prepare a concern', detail: 'Preview how you could add context and review it before sharing.', example: 'Example draft: deposit requested before the first interview.', icon: 'warning' },
  { id: 'save', label: 'Save', title: 'Keep a listing in your workspace', detail: 'See how a saved listing could sit alongside an application and its deadline.', example: 'Example folder: Applications / Design internship.', icon: 'inbox' },
] as const

export function ExtensionPreview() {
  function stepTab(step: typeof extensionSteps[number]) {
    return { id: step.id, label: step.label, content: (
      <div className="extension-specimen">
        <span className="extension-specimen__icon"><Icon name={step.icon} size={24} /></span>
        <h3>{step.title}</h3><p>{step.detail}</p>
        <p className="extension-specimen__example">{step.example}</p>
      </div>
    ) }
  }

  return (
    <div className="preview-frame feature-tabs extension-preview">
      <div className="preview-bar"><span><Icon name="shield" size={17} /> InternProof side panel</span><Badge>Concept</Badge></div>
      <Tabs label="Extension preview steps" items={[stepTab(extensionSteps[0]), stepTab(extensionSteps[1]), stepTab(extensionSteps[2]), stepTab(extensionSteps[3])]} />
    </div>
  )
}

const signals = [
  { id: 'payment', label: 'Payment', quote: 'Pay a refundable training deposit', title: 'Payment before onboarding', detail: 'Refundable is a claim, not a guarantee. Verify the request before paying.' },
  { id: 'urgency', label: 'Urgency', quote: 'before 6 p.m. today', title: 'A same-day deadline', detail: 'Urgency is a reason to pause, not proof of wrongdoing.' },
  { id: 'channel', label: 'Contact', quote: 'send the receipt in this chat', title: 'A receipt requested in chat', detail: 'Verify who requested the receipt before sharing it.' },
] as const

export function ScanPreview() {
  const [open, setOpen] = useState(false)
  const id = useId()

  function signalTab(signal: typeof signals[number]) {
    return { id: signal.id, label: signal.label, content: (
      <div className="demo-panel scan-result">
        <p><mark>{signal.quote}</mark></p>
        <h3>{signal.title}</h3><p>{signal.detail}</p>
      </div>
    ) }
  }

  return (
    <div className="preview-frame feature-tabs">
      <div className="preview-bar"><span><Icon name="file" size={17} /> Offer excerpt</span><Badge>Fictional sample</Badge></div>
      <div className="scan-excerpt">
        <p>“Congratulations on being shortlisted. {open ? <mark>{signals[0].quote}</mark> : signals[0].quote} {open ? <mark>{signals[1].quote}</mark> : signals[1].quote} and {open ? <mark>{signals[2].quote}</mark> : signals[2].quote} to confirm your place.”</p>
      </div>
      <div className="preview-command">
        <Button aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Hide sample findings' : 'Run sample scan'} <Icon name="arrow" size={17} /></Button>
        <p role="status">{open ? 'Three example signals highlighted.' : 'Fictional sample · No uploads or analysis service'}</p>
      </div>
      <div id={id} hidden={!open}>
        <Tabs label="Highlighted evidence" items={[signalTab(signals[0]), signalTab(signals[1]), signalTab(signals[2])]} />
      </div>
    </div>
  )
}
