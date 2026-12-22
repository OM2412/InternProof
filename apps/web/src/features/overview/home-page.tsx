import type { ReactNode } from 'react'
import { OfflineSetup } from '../../app/offline-install'
import { overviewSections as sections, routes } from '../../app/routes'
import { ButtonLink } from '../../shared/ui/controls'
import { Icon } from '../../shared/ui/icon'
import { ExtensionPreview, ScanPreview } from './overview-previews'
import { LiveWatch, LiveReporting } from './overview-community'
import { useIntelligence } from '../community/live-intelligence'
import { ApplicationPreview, ComplaintPreview, ExtensionAvailability, Faq, Founder, Methodology, NightWatchProof } from './overview-stories'
import './overview.css'

const index = [sections.watch, sections.scan, sections.method, sections.extension]

function Story({ section, number, title, children, intro, tone = 'dark' }: {
  section: { id: string; label: string }; number: string; title: string; intro: ReactNode; children: ReactNode; tone?: 'dark' | 'muted' | 'paper'
}) {
  return (
    <section className={`editorial-section editorial-section--${tone}`} aria-labelledby={section.id}>
      <div className="container editorial-split">
        <header className="editorial-intro">
          <p className="eyebrow">{number} / {section.label}</p>
          <h2 id={section.id} tabIndex={-1}>{title}</h2>
          <p>{intro}</p>
        </header>
        <div className="editorial-body">{children}</div>
      </div>
    </section>
  )
}

export function HomePage() {
  const feed = useIntelligence()
  return (
    <div className="overview-page">
      <section className="editorial-hero" aria-labelledby="overview-title">
        <div className="container editorial-hero__inner">
          <div className="editorial-hero__content">
            <p className="eyebrow">Recruitment safety for students</p>
            <h1 id="overview-title">Before you say yes<span>.</span></h1>
            <p>Know what to check before you pay a fee, share an ID, or accept an offer. InternProof shows you how to read recruitment evidence and decide what to verify next.</p>
            <div className="editorial-hero__actions">
              <ButtonLink to={routes.reviews.path}>Scan a listing <Icon name="arrow" size={18} /></ButtonLink>
              <ButtonLink to={`#${sections.scan.id}`} variant="secondary">Try a fictional example</ButtonLink>
            </div>
            <p className="editorial-hero__status"><span aria-hidden="true" /> Public preview · Local scanner · No employer certification</p>
          </div>
          <div className="editorial-hero__visual">
            <img src="/images/hero.webp" srcSet="/images/hero-960.webp 960w, /images/hero.webp 1672w" sizes="(max-width: 850px) 100vw, 75vw" width="1672" height="941" alt="" fetchPriority="high" />
          </div>
        </div>
      </section>
      <nav aria-label="On this page" className="editorial-index">
        <div className="container"><span>In this edition</span><ul>{index.map(({ id, label }) => <li key={id}><a href={`#${id}`}>{label} <Icon name="diagonal" size={14} /></a></li>)}</ul></div>
      </nav>
      <section className="container editorial-start" aria-labelledby="start-here">
        <h2 id="start-here">Start with what you have.</h2>
        <ol>
          <li><strong>A listing or message</strong><p>Paste an excerpt in the local scanner, or check selected text using the <ButtonLink to={routes.extension.path} variant="quiet">Chromium preview</ButtonLink>.</p></li>
          <li><strong>A company or campaign</strong><p>Browse <ButtonLink to={routes.research.path} variant="quiet">evidence profiles</ButtonLink> and verify details independently. Community counts are not fraud findings.</p></li>
          <li><strong>An incident to document</strong><p>Prepare a private timeline with <ButtonLink to={routes.complaints.path} variant="quiet">complaint assistance</ButtonLink>. Filing is always manual.</p></li>
        </ol>
        <OfflineSetup />
      </section>
      <Story section={sections.watch} number="01" title="Look past the job title." intro="Explore moderated campaign activity when available, or read clearly labelled fictional examples. Campaign attribution is not a finding about a company.">
        <LiveWatch feed={feed} />
      </Story>
      <Story section={sections.reports} number="02" tone="muted" title="See where a report stands." intro="See how many eligible reports and unique reporters appear in reviewed campaign activity. Pending allegations and private evidence are not public.">
        <LiveReporting feed={feed} />
      </Story>
      <Story section={sections.scan} number="03" title="From a flag to a reason." intro="Run a scan on one fictional offer. The demo highlights exact phrases, explains why they’re worth checking, and leaves the decision with you.">
        <ScanPreview />
      </Story>
      <Story section={sections.extension} number="04" tone="muted" title="Check the listing where you find it." intro={<>Explore the browser panel for scanning, reviewing evidence, preparing a report, and saving a finding. The demo below is fictional; the <ButtonLink to={routes.extension.path} variant="quiet">developer preview</ButtonLink> scans text locally.</>}>
        <ExtensionPreview />
      </Story>
      <Story section={sections.tracker} number="05" title="Keep the next deadline in sight." intro={<>Track application stages, due dates, and follow-ups in your local workspace. <ButtonLink to={routes.workspace.path} variant="secondary">Open student workspace <Icon name="diagonal" size={16} /></ButtonLink></>}>
        <ApplicationPreview />
      </Story>
      <Story section={sections.method} number="06" tone="paper" title="Start with the source." intro="A warning sign is a reason to investigate, not a verdict. Compare the original evidence against independent sources and leave gaps visible.">
        <Methodology />
      </Story>
      <Story section={sections.complaint} number="07" title="Prepare a complaint. Submit it yourself." intro="A preview of how to assemble a clear record for the relevant government authority. InternProof does not select an authority for you, file complaints, or send evidence.">
        <ComplaintPreview />
        <ButtonLink to={routes.complaints.path}>Open private complaint assistance</ButtonLink>
      </Story>
      <Founder />
      <NightWatchProof />
      <ExtensionAvailability />
      <Faq />
    </div>
  )
}
