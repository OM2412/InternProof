import { useOnline } from '../../app/connection'
import { overviewSections as sections, routes } from '../../app/routes'
import { ButtonLink } from '../../shared/ui/controls'
import { Badge } from '../../shared/ui/feedback'
import { Icon } from '../../shared/ui/icon'
import { historicalShift } from '../nightwatch/evidence'

const applications = [
  { day: '18', date: '2030-08-18', title: 'Design internship', next: 'Application deadline · Check portfolio link', status: 'Draft', tone: 'neutral' },
  { day: '21', date: '2030-08-21', title: 'Research assistant', next: 'Interview · Review the role description', status: 'Interview', tone: 'success' },
  { day: '25', date: '2030-08-25', title: 'Campus ambassador', next: 'Follow-up · Confirm recruiter contact', status: 'Applied', tone: 'warning' },
] as const

export function ApplicationPreview() {
  return (
    <div className="preview-frame">
      <div className="preview-bar"><span><Icon name="clock" size={17} /> Upcoming deadlines</span><Badge>Example schedule</Badge></div>
      <ol className="preview-list tracker-list">
        {applications.map(({ day, date, title, next, status, tone }) => (
          <li key={title}>
            <time dateTime={date}><span>Aug</span><strong>{day}</strong></time>
            <div><strong>{title}</strong><p>{next}</p></div>
            <Badge tone={tone}>{status}</Badge>
          </li>
        ))}
      </ol>
      <p className="preview-footnote">Illustrative dates only. This preview does not store applications or send reminders.</p>
    </div>
  )
}

const sources = [
  { title: 'Keep the original', text: 'Record the exact wording, sender, date, and URL where available. Separate what the listing says from what you infer.' },
  { title: 'Verify independently', text: 'Find an employer’s official careers listing or public contact details separately from the message. Compare the role, domain, and process.' },
  { title: 'Treat other accounts as leads', text: 'A forwarded screenshot, private message, or student post can inform a next check. It does not verify a company or prove an allegation.' },
  { title: 'Show what is unresolved', text: 'Distinguish confirmed facts, inconsistencies, and gaps. Missing information is uncertainty, not evidence of wrongdoing.' },
]

export function Methodology() {
  return <ol className="editorial-steps">{sources.map(({ title, text }, index) => <li key={title}><span aria-hidden="true">0{index + 1}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol>
}

export function ComplaintPreview() {
  return (
    <ol className="editorial-steps">
      <li><span aria-hidden="true">01</span><div><h3>Collect the originals</h3><p>Keep the listing, messages, receipts, and dates. Redact unnecessary personal details from copies you share.</p></div></li>
      <li><span aria-hidden="true">02</span><div><h3>Draft a factual timeline</h3><p>Put events in order, distinguish what happened from what you suspect, and list evidence relevant to each point.</p></div></li>
      <li><span aria-hidden="true">03</span><div><h3>Submit manually through an official channel</h3><p>Independently find the official channel for your location and issue, check its requirements, and submit there yourself. Nothing is filed from InternProof.</p><Badge tone="warning">Manual submission</Badge></div></li>
    </ol>
  )
}

export function Founder() {
  return (
    <section className="editorial-section editorial-section--paper founder-story" aria-labelledby={sections.founder.id}>
      <div className="container founder-story__layout">
        <header className="founder-story__name">
          <p className="eyebrow">About / Founder story</p>
          <h2 id={sections.founder.id} tabIndex={-1}>Om Singh Jadon</h2>
          <p>Founder, InternProof</p>
        </header>
        <figure className="founder-story__portrait">
          <img src="/images/founder.webp" width="496" height="402" alt="Portrait of Om Singh Jadon" loading="lazy" decoding="async" />
          <figcaption>Om Singh Jadon · Founder, InternProof</figcaption>
        </figure>
        <div className="founder-story__copy">
          <h3>Make it easier to ask for proof.</h3>
          <p>A fee, an urgent deadline, or an unexpected request for ID can leave a student deciding without enough information. Om Singh Jadon built InternProof to make the next check clearer: highlight the exact wording, keep it alongside the source, and explain what to verify independently.</p>
          <p>InternProof is an independent project. It helps students assess recruitment evidence; it doesn’t certify employers or file complaints.</p>
          <a className="button button--secondary" href="https://www.linkedin.com/in/om-singh-jadon-b92679314/" target="_blank" rel="noopener noreferrer">
            Connect on LinkedIn <Icon name="diagonal" size={16} />
          </a>
          <a className="editorial-back-link" href={`${routes.home.path}#overview-title`}><Icon name="arrow" size={16} /> Back to overview</a>
        </div>
      </div>
    </section>
  )
}

const proof = [
  { value: `${historicalShift.scheduledHours} hours`, name: 'Scheduled NightWatch shift' },
  { value: historicalShift.repairs.pullRequests.length, name: 'Autonomous repair pull requests' },
  { value: historicalShift.repairs.individualChecksPassed, name: 'Successful individual PR checks' },
  { value: 'Resume', name: 'Checkpoint recovery' },
]

export function NightWatchProof() {
  return (
    <section className="editorial-section nightwatch-story" aria-labelledby={sections.nightwatch.id}>
      <div className="container">
        <header className="editorial-intro">
          <p className="eyebrow">04 / Engineering proof</p>
          <h2 id={sections.nightwatch.id} tabIndex={-1}>NightWatch</h2>
          <p>Durable checkpoints help NightWatch resume eligible repairs after a crash.</p>
        </header>
        <dl className="proof-strip" aria-label="Project-reported NightWatch engineering results">
          {proof.map(({ value, name }) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
        </dl>
        <div className="proof-notes">
          <p>Scheduled-window snapshot; not a live feed.</p>
          <details className="editorial-more">
            <summary>What the record shows</summary>
            <p className="editorial-more__content">Historical schedule summary, not proof of uninterrupted six-hour execution. Successful checks do not count as merges.</p>
          </details>
          <ButtonLink to={routes.missionControl.path} variant="secondary">Open Mission Control <Icon name="arrow" size={16} /></ButtonLink>
        </div>
      </div>
    </section>
  )
}

const questions = [
  { question: 'Can I scan my own offer?', answer: <>Yes. Paste an excerpt into the <ButtonLink variant="quiet" to={routes.reviews.path}>student scanner</ButtonLink> or use the Chromium preview on a recruitment page. The sample scan uses fictional text. The reporting section is live only when the configured service supplies eligible aggregates; otherwise the examples are labelled fictional.</> },
  { question: 'Does a flag mean an employer is a scam?', answer: 'No. A flag identifies wording or context worth checking. Recruitment Watch labels fictional examples separately from reviewed community aggregates. Neither proves fraud or verifies an employer.' },
  { question: 'Does InternProof send my complaint to the government?', answer: 'No. The complaint preview explains how to prepare a record. Find the appropriate official channel independently and submit it yourself.' },
  { question: 'Can I install the extension or save an application now?', answer: <>Desktop Chrome and Edge can load the <ButtonLink variant="quiet" to={routes.extension.path}>unpacked developer preview</ButtonLink>. You can track applications in the student workspace. Extension findings and website records are stored separately; nothing syncs automatically.</> },
]

export function Faq() {
  return (
    <section className="editorial-section editorial-faq" aria-labelledby={sections.faq.id}>
      <div className="container">
        <header className="editorial-intro"><p className="eyebrow">Help / FAQ</p><h2 id={sections.faq.id} tabIndex={-1}>What’s available now?</h2><p>What you can try here, and what remains a preview.</p></header>
        <div className="faq-list">
          {questions.map(({ question, answer }) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
        </div>
        <a className="editorial-back-link" href={`${routes.home.path}#overview-title`}><Icon name="arrow" size={16} /> Back to overview</a>
      </div>
    </section>
  )
}

const browsers = [
  ['Chrome · Desktop', 'Supported target · developer preview'],
  ['Edge · Desktop', 'Supported target · developer preview'],
  ['Other Chromium browsers', 'Untested'],
  ['Firefox', 'Unavailable · compatibility not verified'],
  ['Safari', 'Unavailable · compatibility not verified'],
  ['Mobile browsers', 'Unavailable · desktop package only'],
] as const
const previewDownload = `${import.meta.env.BASE_URL}downloads/internproof-chromium-preview.zip`

export function ExtensionAvailability({ standalone = false }: { standalone?: boolean }) {
  const online = useOnline()
  const Heading = standalone ? 'h1' : 'h2'
  return (
    <section className={`editorial-section editorial-section--muted extension-availability${standalone ? ' extension-availability--standalone' : ''}`} aria-labelledby={sections.download.id} id={standalone ? undefined : 'details-availability'} tabIndex={standalone ? undefined : -1}>
      <div className="container">
        <header className="editorial-intro extension-availability__header">
          <p className="eyebrow">Tools / Extension availability</p>
          <Heading className="extension-availability__title" id={sections.download.id} tabIndex={-1}>Extension download</Heading>
          <p>Load the unpacked developer preview on desktop Chrome or Edge. This is a local review tool, not a store release or a guarantee that a listing is safe.</p>
          {online ? <a className="button button--primary" href={previewDownload} download>Download Chromium preview (.zip) <Icon name="arrow" size={17} /></a> : <p role="status">Reconnect to download the extension ZIP.</p>}
          <p>Windows, Linux and macOS · Chromium 109+ target. Manual browser verification is still pending.</p>
        </header>
        <div className="extension-install">
          <ul className="availability-list" aria-label="Availability by browser">
            {browsers.map(([browser, status]) => <li key={browser}><strong>{browser}</strong><span>{status}</span></li>)}
          </ul>
          <div className="extension-install__steps">
            <h3>Install in developer mode</h3>
            <ol>
              <li>Extract the ZIP. On Windows, use <strong>Extract All</strong>; on macOS, double-click it in Finder; on Linux, use an archive manager or <code>unzip internproof-chromium-preview.zip</code>.</li>
              <li>In Chrome, enter <code>chrome://extensions</code> in the address bar. In Edge, enter <code>edge://extensions</code>. Turn on <strong>Developer mode</strong>.</li>
              <li>Choose <strong>Load unpacked</strong> and select the extracted folder containing <code>manifest.json</code>. Use the browser’s Extensions menu to pin InternProof.</li>
              <li>On a recruitment page, select an excerpt, open InternProof, and select <strong>Scan selected text</strong>. Page-wide extraction requires choosing <strong>Allow and scan this page</strong>.</li>
            </ol>
          </div>
          <div className="extension-install__handoff">
            <h3>Move text to the workspace yourself</h3>
            <p>Set the workspace site origin in the popup if you aren’t using the local default. In the scan panel, open <strong>Manual workspace handoff</strong>, review the redacted text, and copy only what you explicitly choose to share. Open the student scanner and paste it yourself. No data is transferred or synced when the site opens.</p>
            <ButtonLink variant="secondary" to={routes.reviews.path}>Open student scanner</ButtonLink>
            <a className="editorial-back-link" href={`${routes.home.path}#overview-title`}><Icon name="arrow" size={16} /> Back to overview</a>
          </div>
        </div>
      </div>
    </section>
  )
}

export function ExtensionPage() {
  return <div className="overview-page"><ExtensionAvailability standalone /></div>
}
