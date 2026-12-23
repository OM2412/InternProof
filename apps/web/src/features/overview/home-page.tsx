import type { ReactNode } from 'react'
import { OfflineSetup } from '../../app/offline-install'
import { overviewSections as sections, routes } from '../../app/routes'
import { ButtonLink } from '../../shared/ui/controls'
import { Icon } from '../../shared/ui/icon'
import type { IconName } from '../../shared/ui/icon'
import { ExtensionPreview, ScanPreview } from './overview-previews'
import { LiveWatch, LiveReporting } from './overview-community'
import { feedLabels, useIntelligence } from '../community/live-intelligence'
import { ApplicationPreview, ComplaintPreview, ExtensionAvailability, Faq, Founder, Methodology, NightWatchProof } from './overview-stories'
import './overview.css'

const index = [
  { id: 'product-demo', label: 'Demo' },
  { id: sections.scan.id, label: 'Scan' },
  { id: sections.tracker.id, label: 'Save' },
  { id: sections.method.id, label: 'Verify' },
  { id: sections.nightwatch.id, label: 'NightWatch' },
  { id: 'details-resources', label: 'Details & resources' },
]

const resources: { icon: IconName; tag: string; title: string; summary: string; to: string }[] = [
  { icon: 'file', tag: 'Guide', title: 'Verification & Evidence Guide', summary: 'Check offer details and prepare a factual record.', to: '#details-verification' },
  { icon: 'shield', tag: 'Browser tool', title: 'Chrome Extension Download', summary: 'Preview ZIP, install steps, and browser support.', to: routes.extension.path },
  { icon: 'info', tag: 'Our mission', title: 'Founder Story & Mission', summary: 'Why Om Singh Jadon built InternProof.', to: '#founder' },
  { icon: 'grid', tag: 'Help', title: 'Availability & FAQ', summary: 'What works offline, what is live, and answers.', to: '#details-availability' },
  { icon: 'file', tag: 'Legal', title: 'Terms & Conditions', summary: 'Plain-English terms, limitations, and responsibilities.', to: routes.terms.path },
  { icon: 'info', tag: 'Privacy', title: 'Privacy & Limitations', summary: 'Local data, optional services, and privacy controls.', to: routes.privacy.path },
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

function BackToOverview() {
  return <a className="editorial-back-link" href={`${routes.home.path}#overview-title`}><Icon name="arrow" size={16} /> Back to overview</a>
}

function ResourceCard({ icon, tag, title, summary, to }: typeof resources[number]) {
  return <ButtonLink to={to} variant="quiet" className="editorial-resource-card">
    <span className="editorial-resource-card__icon"><Icon name={icon} size={20} /><span>{tag}</span><Icon name="diagonal" size={15} /></span>
    <strong>{title}</strong>
    <span className="editorial-resource-card__summary">{summary}</span>
  </ButtonLink>
}

function ResourceDetail({ id, number, title, intro, children }: {
  id: string; number: string; title: string; intro: string; children: ReactNode
}) {
  return <section className="editorial-section editorial-resource-detail" aria-labelledby={id}>
    <div className="container">
      <header className="editorial-intro">
        <p className="eyebrow">{number} / Resource guide</p>
        <h2 id={id} tabIndex={-1}>{title}</h2>
        <p>{intro}</p>
      </header>
      {children}
      <BackToOverview />
    </div>
  </section>
}

function DetailsHub() {
  return <div className="editorial-resource-hub" id="details-resources" tabIndex={-1}>
    <section className="editorial-section editorial-resource-index" aria-labelledby="details-title">
      <div className="container">
        <header className="editorial-intro">
          <p className="eyebrow">05 / Details &amp; resources</p>
          <h2 id="details-title">Explore the details.</h2>
          <p>Practical guides, availability, privacy, and project terms.</p>
        </header>
        <nav className="editorial-resource-grid" aria-label="Project details and resources">
          {resources.map((resource) => <ResourceCard key={resource.title} {...resource} />)}
        </nav>
      </div>
    </section>
    <ResourceDetail id="details-verification" number="01" title="Verification & Evidence Guide" intro="Keep original wording, independent checks, and unresolved questions distinct.">
      <div className="editorial-guide-grid">
        <section className="editorial-guide-panel" aria-labelledby="verification-steps-title">
          <h3 id="verification-steps-title">Verify an offer</h3>
          <Methodology />
        </section>
        <section className="editorial-guide-panel" aria-labelledby="evidence-steps-title">
          <h3 id="evidence-steps-title">Prepare an evidence record</h3>
          <ComplaintPreview />
        </section>
      </div>
    </ResourceDetail>
    <Founder />
    <ExtensionAvailability />
    <Faq />
  </div>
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
      <section className="editorial-section editorial-demo" id="product-demo" aria-labelledby="product-demo-title">
        <div className="container editorial-demo__layout">
          <header className="editorial-intro editorial-demo__intro">
            <p className="eyebrow">Product Demo</p>
            <h2 id="product-demo-title">See InternProof in action.</h2>
            <p>Explore how InternProof helps students review recruitment evidence, understand payment-related signals, and organize their next steps.</p>
            <a className="button button--secondary" href="https://youtu.be/KnOECHaa228" target="_blank" rel="noopener noreferrer">
              Watch on YouTube <Icon name="diagonal" size={16} />
            </a>
          </header>
          <div className="editorial-demo__frame">
            <iframe
              src="https://www.youtube-nocookie.com/embed/KnOECHaa228"
              title="InternProof product demonstration"
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
        </div>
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
      <section className="editorial-section editorial-verify" aria-labelledby={sections.method.id}>
        <div className="container">
          <header className="editorial-intro">
            <p className="eyebrow">03 / {sections.method.label}</p>
            <h2 id={sections.method.id} tabIndex={-1}>Verify the evidence.</h2>
            <p>Compare original wording with independent sources; signals aren't verdicts.</p>
          </header>
          <p className="editorial-feed-status" role="status">{feedLabels[feed.state]}</p>
        <div className="editorial-verification">
            <div className="editorial-verification__card" id={sections.watch.id} tabIndex={-1}><LiveWatch feed={feed} /></div>
            <div className="editorial-verification__card" id={sections.reports.id} tabIndex={-1}><LiveReporting feed={feed} /></div>
          </div>
          <p className="editorial-support-links">Find <ButtonLink to={routes.research.path} variant="quiet">public evidence profiles</ButtonLink> or <ButtonLink to={routes.complaints.path} variant="quiet">draft a complaint</ButtonLink>. Official filing is always manual.</p>
        </div>
      </section>
      <NightWatchProof />
      <DetailsHub />
    </div>
  )
}
