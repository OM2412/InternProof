import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { categoryLabels } from '../../../../contracts/v1/reports.ts'
import { dayKey } from '../../../../contracts/v1/report-validation.ts'
import { Button, ButtonLink, Field } from '../../shared/ui/controls'
import { Alert, Card } from '../../shared/ui/feedback'
import { apiOrigin } from '../../app/api-service'
import { useOnline } from '../../app/connection'
import { routes } from '../../app/routes'
import { feedLabels, useIntelligence } from './live-intelligence'
import { attributionLabel, Counts } from './activity-summary'

function Bars({ title, values }: { title: string; values: { label: string; count: number }[] }) {
  const max = Math.max(1, ...values.map(({ count }) => count))
  return <Card className="community-stack"><h2>{title}</h2>
    {values.length ? <ul className="community-chart" tabIndex={0} aria-label={title}>{values.map(({ label, count }) => <li key={label}>
      <span>{label}</span><meter min={0} max={max} value={count} aria-hidden="true" /><strong>{count}</strong>
    </li>)}</ul> : <p>No eligible records for this date range.</p>}
  </Card>
}

export function IntelligencePage() {
  const [params, setParams] = useSearchParams()
  const online = useOnline()
  const campaignId = params.get('campaign')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('reports')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [filter, setFilter] = useState<{ from?: string; to?: string }>({})
  const [error, setError] = useState('')
  const feed = useIntelligence(filter.from, filter.to)
  const { snapshot } = feed
  const campaign = snapshot?.campaigns.find(({ id }) => id === campaignId)
  const data = campaign ?? snapshot
  const rows = (snapshot?.campaigns ?? []).filter(({ label }) => label.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) =>
    sort === 'name' ? a.label.localeCompare(b.label) : sort === 'reviewed' ? b.evidenceReviewed - a.evidenceReviewed || a.label.localeCompare(b.label) : b.reports - a.reports || a.label.localeCompare(b.label))

  return <div className="container plain-page community-stack">
    <header><p className="eyebrow">Community / Recruitment intelligence</p><h1>{campaign?.label ?? 'Recruitment activity'}</h1>
      <p>These are moderated community reports, not official findings. A reported recruitment campaign may be unaffiliated with the company it names. No source text or reporter identities are published.</p></header>
    <p className="muted" role="status">{feedLabels[feed.state]}</p>
    <div className="community-actions"><ButtonLink to={routes.reports.path}>Submit or review a private report</ButtonLink>
      <ButtonLink variant="secondary" to={campaign ? `${routes.research.path}?type=campaign&id=${encodeURIComponent(campaign.id)}` : routes.research.path}>{campaign ? 'Open campaign evidence profile' : 'Browse company and campaign profiles'}</ButtonLink>
      {campaign && <ButtonLink variant="secondary" to={`${routes.reports.path}?campaign=${campaign.id}`}>Request a campaign correction</ButtonLink>}
      {campaignId && <Button variant="quiet" onClick={() => setParams({})}>Back to all campaigns</Button>}</div>
    {apiOrigin && online && <Card><form className="community-actions" onSubmit={(event) => {
      event.preventDefault()
      if ((from && !dayKey(from)) || (to && !dayKey(to)) || (from && to && from > to) ||
        ((to || from) && (to > new Date().toISOString().slice(0, 10) || from > new Date().toISOString().slice(0, 10))) || (from && Date.parse(to || new Date().toISOString().slice(0, 10)) - Date.parse(from) >= 366 * 86_400_000)) {
        setError('Choose a UTC date range of at most 366 days, ending today or earlier.'); return
      }
      setError(''); setFilter({ from: from || undefined, to: to || undefined })
    }}><Field label="From (UTC)" type="date" value={from} onChange={(event) => setFrom(event.currentTarget.value)} />
      <Field label="To (UTC)" type="date" value={to} onChange={(event) => setTo(event.currentTarget.value)} />
      <Button type="submit" variant="secondary">Apply dates</Button></form></Card>}
    {error && <Alert title="Check dates" tone="warning" announce="assertive">{error}</Alert>}
    {snapshot && campaignId && !campaign && <Alert title="No eligible campaign activity in this range">Change the date range or return to all campaigns.</Alert>}
    {snapshot && data && (!campaignId || campaign) && <>
      <p className="muted">{snapshot.from} through {snapshot.to} UTC · Grouped by submission date</p>
      {campaign && <p>{attributionLabel(campaign)}</p>}
      <Card><Counts values={campaign ?? snapshot.totals} /></Card>
      <div className="community-chart-grid">
        <Bars title="Reports by day" values={data.trend.map(({ day, reports }) => ({ label: day, count: reports }))} />
        <Bars title="Report categories" values={data.categories.map(({ category, reports }) => ({ label: categoryLabels[category], count: reports }))} />
      </div>
      {!campaignId && <Card className="community-stack"><h2>Campaign activity</h2>
        <div className="community-actions"><Field label="Search campaign aliases" type="search" value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
          <label>Sort by <select value={sort} onChange={(event) => setSort(event.currentTarget.value)}><option value="reports">Reports</option><option value="reviewed">Evidence reviewed</option><option value="name">Name</option></select></label></div>
        {rows.length ? <ul className="community-campaigns">{rows.map((item) => <li key={item.id}>
          <Link to={`${routes.intelligence.path}?campaign=${item.id}`}>{item.label}</Link><p className="muted">{attributionLabel(item)}</p><Counts values={item} />
        </li>)}</ul> : <p>{search ? 'No campaigns match that search.' : 'No eligible campaigns in this date range.'}</p>}
      </Card>}
    </>}
  </div>
}
