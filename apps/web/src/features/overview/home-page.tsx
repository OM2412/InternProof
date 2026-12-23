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

const index = [
  { id: sections.scan.id, label: 'Scan' },
  { id: sections.tracker.id, label: 'Save' },
  { id: sections.method.id, label: 'Verify' },
  { id: sections.nightwatch.id, label: 'NightWatch' },
]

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
            <p>Check fee and stipend wording before deciding what to do next.</p>
            <div className="editorial-hero__actions">
              <ButtonLink to={routes.reviews.path}>Scan an offer now <Icon name="arrow" size={18} /></ButtonLink>
              <ButtonLink to={routes.missionControl.path} variant="quiet" className="editorial-hero__proof-link">NightWatch 6-hour record <Icon name="arrow" size={16} /></ButtonLink>
            </div>
            <p className="editorial-hero__status"><span aria-hidden="true" /> Findings describe supplied text; employers are not verified.</p>
          </div>
          <div className="editorial-hero__visual">
            <img src="/images/hero.webp" srcSet="/images/hero-960.webp 960w, /images/hero.webp 1672w" sizes="(max-width: 850px) 100vw, 75vw" width="1672" height="941" alt="" fetchPriority="high" />
          </div>
        </div>
      </section>
      <nav aria-label="On this page" className="editorial-index">
        <div className="container"><span>In this edition</span><ul>{index.map(({ id, label }) => <li key={id}><a href={`#${id}`}>{label} <Icon name="diagonal" size={14} /></a></li>)}</ul></div>
      </nav>
      <section className="container editorial-start judge-walkthrough" aria-labelledby="judge-walkthrough-title">
        <header><p className="eyebrow">Start here</p><h2 id="judge-walkthrough-title">3-Step Judge Walkthrough</h2></header>
        <ol aria-label="Three steps to review an offer">
          <li><span aria-hidden="true">1</span><strong>Paste offer</strong></li>
          <li><span aria-hidden="true">2</span><strong>Check fee signals</strong></li>
          <li><span aria-hidden="true">3</span><strong>Save or draft report</strong></li>
        </ol>
        <details className="editorial-more">
          <summary>Use the scanner offline</summary>
          <div className="editorial-more__content"><OfflineSetup /></div>
        </details>
      </section>
      <Story section={sections.scan} number="01" title="Scan a listing." intro="Paste an offer; check exact fee and stipend wording.">
        <ScanPreview />
        <details className="editorial-more" id={sections.extension.id}>
          <summary>See the browser-extension preview</summary>
          <div className="editorial-more__content"><ExtensionPreview /><ButtonLink to={routes.extension.path} variant="secondary">Get the Chromium preview</ButtonLink></div>
        </details>
      </Story>
      <Story section={sections.tracker} number="02" tone="muted" title="Save and track your next step." intro="Track application stages and deadlines in your browser.">
        <ApplicationPreview />
        <ButtonLink to={routes.workspace.path} variant="secondary">Open student workspace <Icon name="diagonal" size={16} /></ButtonLink>
      </Story>
      <Story section={sections.method} number="03" title="Verify the evidence." intro="Compare original wording with independent sources; signals aren't verdicts.">
        <div className="editorial-verification">
          <div id={sections.watch.id} tabIndex={-1}><LiveWatch feed={feed} /></div>
          <div id={sections.reports.id} tabIndex={-1}><LiveReporting feed={feed} /></div>
        </div>
        <p className="editorial-support-links">Find <ButtonLink to={routes.research.path} variant="quiet">public evidence profiles</ButtonLink> or <ButtonLink to={routes.complaints.path} variant="quiet">draft a complaint</ButtonLink>. Official filing is always manual.</p>
        <details className="editorial-more">
          <summary>How to verify and prepare evidence</summary>
          <div className="editorial-more__content"><Methodology /><ComplaintPreview /></div>
        </details>
        <details className="editorial-more">
          <summary>More project details, availability and FAQ</summary>
          <div className="editorial-more__content"><Founder /><ExtensionAvailability /><Faq /></div>
        </details>
      </Story>
      <NightWatchProof />
    </div>
  )
}
