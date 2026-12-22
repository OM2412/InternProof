import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { createReportClient, reportProblem, ReportRequestError } from '../../../../contracts/v1/report-client.ts'
import { referenceUrl, subjectRef } from '../../../../contracts/v1/research-validation.ts'
import type { CompanyProfile, ResearchDetail, ResearchDirectory } from '../../../../contracts/v1/research.ts'
import { categoryLabels } from '../../../../contracts/v1/reports.ts'
import type { CampaignActivity } from '../../../../contracts/v1/reports.ts'
import { Button, ButtonLink, Field } from '../../shared/ui/controls'
import { Alert, Badge, Card } from '../../shared/ui/feedback'
import { routes } from '../../app/routes'
import { apiOrigin } from '../../app/api-service'
import { useOnline } from '../../app/connection'
import { feedLabels, useIntelligence } from './live-intelligence'
import { EvidenceTimeline } from './evidence-timeline'
import './community.css'

const profileLink = (type: 'company' | 'campaign', id: string) => `${routes.research.path}?type=${type}&id=${id}`
const labels: Record<CompanyProfile['verification'], string> = { unverified: 'Identity not verified', source_supported: 'Official domain supported by a reviewed source', conflicting_sources: 'Reviewed identity sources disagree' }

function CategoryChart({ activity }: { activity: CampaignActivity }) {
  const max = Math.max(1, ...activity.categories.map(({ reports }) => reports))
  return <Card className="community-stack"><h2>Moderated report categories</h2><p>These counts describe eligible allegations, not findings of misconduct.</p>
    <ul className="community-chart" aria-label="Report counts by category">{activity.categories.map(({ category,reports }) => <li key={category}>
      <span>{categoryLabels[category]}</span><meter min={0} max={max} value={reports} aria-hidden="true" /><strong>{reports}</strong></li>)}</ul>
    <details><summary>Category counts as a table</summary><div className="research-table"><table><caption>Eligible reports by category</caption>
      <thead><tr><th scope="col">Category</th><th scope="col">Reports</th></tr></thead><tbody>{activity.categories.map(({ category,reports }) => <tr key={category}><th scope="row">{categoryLabels[category]}</th><td>{reports}</td></tr>)}</tbody></table></div></details>
  </Card>
}

export function ResearchPage() {
  const [params] = useSearchParams()
  const online = useOnline()
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [attempt, retry] = useState(0)
  const [result, setResult] = useState<ResearchDirectory | ResearchDetail>()
  const [problem, setProblem] = useState('')
  const [compare, setCompare] = useState<string[]>([])
  const type = params.get('type')
  const id = params.get('id')
  const ref = subjectRef({ type, id })
  const feed = useIntelligence()
  const revision = feed.snapshot?.revision
  useEffect(() => {
    const current = new AbortController()
    const ref = subjectRef({ type, id })
    setResult(undefined); setProblem('')
    if ((type || id) && !ref) { setProblem('This profile link is not valid.'); return }
    if (!apiOrigin || !online) return
    const origin = apiOrigin
    void (async () => {
      try {
        const api = createReportClient(origin).research
        const data = ref ? await api.detail(ref, current.signal) : await api.directory(query, current.signal)
        if (!current.signal.aborted) setResult(data)
      } catch (error) {
        if (!current.signal.aborted) setProblem(error instanceof ReportRequestError && error.status === 404 ? 'This profile is unavailable.' : reportProblem(error))
      }
    })()
    return () => current.abort()
  }, [type,id,query,attempt,revision,online])
  const detail = result && 'sources' in result ? result : undefined
  const directory = result && 'companies' in result ? result : undefined
  const career = referenceUrl(detail?.company?.careersUrl)
  const activity = feed.snapshot?.campaigns.find((item) => item.id === detail?.campaign?.id)
  const selected = directory?.campaigns.filter((item) => compare.includes(item.id)) ?? []

  return <div className="container plain-page community-stack">
    <header><p className="eyebrow">Evidence desk / Company and campaign profiles</p><h1>{detail?.company?.name ?? detail?.campaign?.label ?? 'Research directory'}</h1>
      <p>Separate company identity from recruitment activity. A name, a domain mismatch, or report count is not a finding of fraud.</p></header>
    <div className="community-actions"><ButtonLink variant="secondary" to={routes.intelligence.path}>Live report dashboard</ButtonLink>
      {!!(type || id) && <ButtonLink variant="secondary" to={routes.research.path}>Back to profiles</ButtonLink>}
      {ref && detail && <ButtonLink to={`${routes.reports.path}?subject=${ref.type}&subjectId=${ref.id}`}>Respond or request a correction</ButtonLink>}</div>
    {apiOrigin && online && !ref && !type && !id && <Card><form className="community-actions" onSubmit={(event) => { event.preventDefault(); setCompare([]); setQuery(input.trim()); retry((current) => current + 1) }}>
      <Field type="search" label="Search names, domains, or aliases" maxLength={120} value={input} onChange={(event) => setInput(event.currentTarget.value)} />
      <Button type="submit">Search profiles</Button></form></Card>}
    {!apiOrigin || !online ? <Alert title="Research unavailable">{!online ? 'Reconnect to load company and campaign profiles.' : 'This preview has no configured research service.'}</Alert>
      : problem ? <Alert title="Research unavailable" tone="warning" announce="polite"><p>{problem}</p>{(ref || (!type && !id)) && <Button variant="secondary" onClick={() => retry((current) => current + 1)}>Retry</Button>}</Alert>
        : !result && <p role="status">Loading research records…</p>}
    {directory && <>
      {directory.limited && <p className="muted">Showing up to 50 matches per type. Narrow the search to see other results.</p>}
      <div className="community-chart-grid">
        <Card className="community-stack"><h2>Companies</h2>{directory.companies.length ? <ul className="community-campaigns">{directory.companies.map((item) => <li key={item.id}>
          <Link to={profileLink('company',item.id)}>{item.name}</Link><p>{item.domain ?? 'Domain unavailable'} · {labels[item.verification]}</p>
        </li>)}</ul> : <p>No company profiles match this search.</p>}</Card>
        <Card className="community-stack"><h2>Recruitment campaigns</h2>{directory.campaigns.length ? <ul className="community-campaigns">{directory.campaigns.map((item) => <li key={item.id}>
          <Link to={profileLink('campaign',item.id)}>{item.label}</Link><p>{item.attribution === 'possible_impersonation' ? 'Possible impersonation' : 'Attribution unverified'} · not a company finding</p>
          <label><input type="checkbox" checked={compare.includes(item.id)} disabled={compare.length >= 3 && !compare.includes(item.id)} onChange={(event) => {
            const checked = event.currentTarget.checked; setCompare((old) => checked ? [...old,item.id].slice(0,3) : old.filter((key) => key !== item.id))
          }} /> Compare {item.label}</label>
        </li>)}</ul> : <p>No campaigns match this search.</p>}</Card>
      </div>
      {selected.length >= 2 && <Card className="community-stack"><h2>Campaign comparison</h2><p role="status">{feedLabels[feed.state]}. Counts use the same date range{feed.snapshot ? ` (${feed.snapshot.from} through ${feed.snapshot.to} UTC)` : ''}.</p>
        <div className="research-table" role="region" tabIndex={0} aria-label="Campaign comparison"><table><caption>Attribution and reviewed reporting activity; no reputation score</caption>
          <thead><tr>{['Campaign','Attribution','Reports','Reporters','Evidence examined'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{selected.map((item) => { const counts = feed.snapshot?.campaigns.find(({ id }) => id === item.id); return <tr key={item.id}>
            <th scope="row">{item.label}</th><td>{item.attribution === 'possible_impersonation' ? 'Possible impersonation' : 'Unverified'}</td>
            {[counts?.reports, counts?.uniqueReporters, counts?.evidenceReviewed].map((count,index) => <td key={index}>{feed.snapshot ? count ?? 0 : 'Unavailable'}</td>)}
          </tr> })}</tbody></table></div></Card>}
    </>}
    {ref && detail && <p className="muted">Profile ID: <code>{ref.id}</code></p>}
    {detail?.company && <Card className="community-stack"><h2>Company identity</h2><Badge>{labels[detail.company.verification]}</Badge>
      <p>Listed domain: {detail.company.domain ?? 'Unavailable'}</p><p>Aliases: {detail.company.aliases.join(', ') || 'None recorded'}</p>
      {career ? <p>Listed careers URL: <a href={career} target="_blank" rel="noopener noreferrer">{career}</a>. Check the evidence timeline for reviewed sources.</p> : <p>Careers URL unavailable.</p>}
      <h3>Campaigns that reference this identity</h3><p>These links do not imply that the company operated any of the campaigns.</p>
      {detail.campaigns.length ? <ul>{detail.campaigns.map((item) => <li key={item.id}><Link to={profileLink('campaign',item.id)}>{item.label}</Link></li>)}</ul> : <p>No related campaign profiles.</p>}
    </Card>}
    {detail?.campaign && <Card className="community-stack"><h2>Campaign attribution</h2><Badge tone="warning">{detail.campaign.attribution === 'possible_impersonation' ? 'Possible impersonation' : 'Unverified'}</Badge>
      <p>Company named or referenced: {detail.campaign.company ? <Link to={profileLink('company',detail.campaign.company.id)}>{detail.campaign.company.name}</Link> : 'Unavailable'}. This does not establish affiliation.</p>
      <p>Aliases: {detail.campaign.aliases.join(', ') || 'None recorded'}</p><p role="status">{feedLabels[feed.state]}</p>
      {feed.snapshot && <p>{activity?.reports ?? 0} eligible reports · {activity?.uniqueReporters ?? 0} distinct reporters · {activity?.evidenceReviewed ?? 0} evidence reviews ({feed.snapshot.from} through {feed.snapshot.to} UTC)</p>}
    </Card>}
    {activity && <CategoryChart activity={activity} />}
    {detail && <EvidenceTimeline sources={detail.sources} conflicts={detail.conflicts} />}
  </div>
}
