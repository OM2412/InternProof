import { Card } from '../../shared/ui/feedback'
import './complaints.css'

export function TermsPage() {
  return <div className="workspace-page complaints">
    <header className="workspace-intro">
      <p className="eyebrow">About / Terms</p>
      <h1>Terms &amp; Conditions</h1>
      <p>Plain-language terms for using InternProof’s student tools and informational resources.</p>
    </header>
    <Card className="workspace-stack">
      <h2>Using InternProof</h2>
      <dl className="workspace-stack">
        <div><dt><strong>Purpose &amp; scope</strong></dt><dd>InternProof analyzes recruitment wording you provide, in your browser, to help you inspect fee and stipend terms and organize your own evidence.</dd></div>
        <div><dt><strong>No legal advice or employer verification</strong></dt><dd>Findings describe only what the supplied text says. InternProof does not legally verify employers, confirm fraud, guarantee job legitimacy, or act as a law-enforcement agency.</dd></div>
        <div><dt><strong>No government affiliation</strong></dt><dd>Links and guidance for official services such as 1930/NCRP, Chakshu, NCH 1915, and AICTE are informational only. InternProof does not file official complaints or FIRs for you.</dd></div>
        <div><dt><strong>Local-first data &amp; optional auth</strong></dt><dd>Core scanning, application tracking, and resume matching run locally in your browser; no account is required. Optional private sync and moderated community reporting require your explicit consent and short-lived OIDC bearer tokens on a configured API.</dd></div>
        <div><dt><strong>Your responsibility &amp; acceptable use</strong></dt><dd>Review redacted text before exporting or sharing it. You are responsible for your submissions and must not provide fabricated evidence or make defamatory allegations.</dd></div>
        <div><dt><strong>Open-source license &amp; contact</strong></dt><dd>InternProof is open source under the MIT License in the <a href="https://github.com/OM2412/InternProof">project repository</a>. Use the repository’s issue and discussion channels for project questions.</dd></div>
      </dl>
    </Card>
  </div>
}
