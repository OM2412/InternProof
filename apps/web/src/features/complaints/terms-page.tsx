import type { ReactNode } from 'react'
import { routes } from '../../app/routes'
import { ButtonLink } from '../../shared/ui/controls'
import { Icon } from '../../shared/ui/icon'
import './terms.css'

const clauses = [
  { id: 'terms-01', number: '01', title: 'Scope & Independent Project' },
  { id: 'terms-02', number: '02', title: 'Local-First Processing & Browser Storage' },
  { id: 'terms-03', number: '03', title: 'No Employer Certification or Official Filing' },
  { id: 'terms-04', number: '04', title: 'Community Reports & Public Intelligence' },
  { id: 'terms-05', number: '05', title: 'Optional API Tokens & Third-Party Services' },
  { id: 'terms-06', number: '06', title: 'Acceptable Use & Limitation of Liability' },
  { id: 'terms-07', number: '07', title: 'Updates & Contact' },
] as const

function Clause({ id, number, title, children }: {
  id: string; number: string; title: string; children: ReactNode
}) {
  return <section className="terms-clause" id={id} aria-labelledby={`${id}-title`} tabIndex={-1}>
    <header className="terms-clause__heading">
      <span aria-hidden="true">{number}</span>
      <h2 id={`${id}-title`} tabIndex={-1}>{title}</h2>
    </header>
    <div className="terms-clause__content">{children}</div>
  </section>
}

function TableOfContents() {
  return <>
    <nav className="terms-toc__desktop" aria-label="Terms table of contents">
      <p className="terms-toc__title">On this page</p>
      <ol>{clauses.map(({ id, number, title }) => <li key={id}><a href={`#${id}`}><span>{number}</span>{title}</a></li>)}</ol>
    </nav>
    <details className="terms-toc__mobile">
      <summary>Jump to section</summary>
      <nav aria-label="Terms table of contents">
        <ol>{clauses.map(({ id, number, title }) => <li key={id}><a href={`#${id}`}><span>{number}</span>{title}</a></li>)}</ol>
      </nav>
    </details>
  </>
}

export function TermsPage() {
  return <div className="terms-page">
    <header className="terms-hero">
      <div className="container">
        <p className="eyebrow">Legal · Terms of use</p>
        <h1>Terms &amp; Conditions</h1>
        <p className="terms-hero__summary">Clear terms for a local-first tool that helps students review recruitment wording.</p>
        <ul className="terms-metadata" aria-label="Key limitations">
          <li>Local-First Tool</li>
          <li>No Employer Verification</li>
          <li>No Legal Advice</li>
        </ul>
      </div>
    </header>

    <section className="terms-glance container" aria-labelledby="terms-glance-title">
      <h2 id="terms-glance-title">At a Glance</h2>
      <div className="terms-glance__grid">
        <article><span aria-hidden="true">01</span><h3>What stays on your device</h3><p>Core scans, tracker records, and resume matching work locally in your browser.</p></article>
        <article><span aria-hidden="true">02</span><h3>What InternProof does NOT do</h3><p>It does not verify employers, determine fraud, or submit official complaints.</p></article>
        <article><span aria-hidden="true">03</span><h3>Your responsibility before filing</h3><p>Review and redact your evidence; submit it yourself through an official channel.</p></article>
      </div>
    </section>

    <div className="terms-layout container">
      <aside className="terms-layout__toc"><TableOfContents /></aside>
      <div className="terms-clauses">
        <Clause id="terms-01" number="01" title="Scope &amp; Independent Project">
          <p>InternProof is an independent open-source student tool. It analyzes recruitment wording you provide to help inspect fee and stipend terms and organize your own evidence.</p>
          <ul><li>Use the service for informational support, not as a substitute for professional advice.</li><li>InternProof is not affiliated with any employer, government department, or official reporting portal.</li></ul>
        </Clause>
        <Clause id="terms-02" number="02" title="Local-First Processing &amp; Browser Storage">
          <p>Core scanning, application tracking, and resume matching run locally in your browser; no account is required. The analyzer applies deterministic rules, and listing text you scan is not sent to an external AI service.</p>
          <ul><li>Records you choose to save remain in this browser unless you explicitly use an optional service.</li><li>Anyone with access to your browser profile or device may be able to access locally stored records. Use the privacy controls to review or remove them.</li></ul>
        </Clause>
        <Clause id="terms-03" number="03" title="No Employer Certification or Official Filing">
          <p>Findings describe only what the supplied text states. InternProof does not legally verify employers, confirm fraud, guarantee job legitimacy, or act as a law-enforcement agency.</p>
          <ul><li>Guidance linking to 1930/NCRP, Chakshu, NCH 1915, or AICTE is informational only; InternProof is not affiliated with those services.</li><li>InternProof does not file official complaints or FIRs for you. You must independently verify the right channel and submit any report yourself.</li></ul>
        </Clause>
        <Clause id="terms-04" number="04" title="Community Reports &amp; Public Intelligence">
          <p>Public intelligence and community features may display limited, moderated aggregates or clearly labelled examples. A report, review, or signal is not proof of wrongdoing.</p>
          <ul><li>Community information may be incomplete, disputed, or out of date; verify important details independently.</li><li>InternProof does not certify report authors, employers, or the accuracy of third-party statements.</li></ul>
        </Clause>
        <Clause id="terms-05" number="05" title="Optional API Tokens &amp; Third-Party Services">
          <p>Optional private sync and moderated community reporting require your explicit consent and short-lived OIDC bearer tokens on a configured API.</p>
          <ul><li>These features are not required for local scanning or tracking. Review each consent prompt before sending information.</li><li>Configured identity, hosting, or other third-party services may have their own terms and privacy practices.</li></ul>
        </Clause>
        <Clause id="terms-06" number="06" title="Acceptable Use &amp; Limitation of Liability">
          <p>Use InternProof lawfully and responsibly. You are responsible for the content you enter, export, or share.</p>
          <ul><li>Do not submit fabricated evidence, expose another person’s private information, or publish defamatory allegations.</li><li>Review redacted text before exporting or sharing. Do not treat an analyzer result as legal, financial, or employment advice.</li><li>The project is provided as-is, without a guarantee that every signal is complete, current, or suitable for a particular decision.</li></ul>
        </Clause>
        <Clause id="terms-07" number="07" title="Updates &amp; Contact">
          <p>These terms may change as the open-source project evolves. The current version is published with the project.</p>
          <ul><li>InternProof is released under the <a href="https://github.com/OM2412/InternProof/blob/main/LICENSE">MIT License</a>.</li><li>For project questions or to report an issue, visit the <a href="https://github.com/OM2412/InternProof" target="_blank" rel="noopener noreferrer">InternProof repository</a>.</li></ul>
        </Clause>
      </div>
    </div>

    <nav className="terms-actions container" aria-label="Terms page links">
      <ButtonLink to={routes.privacy.path} variant="secondary">Privacy &amp; Limitations</ButtonLink>
      <ButtonLink to={routes.reviews.path} variant="secondary">Opportunity Scanner</ButtonLink>
      <ButtonLink to={routes.home.path} variant="quiet">Home <Icon name="arrow" size={16} /></ButtonLink>
    </nav>
  </div>
}
