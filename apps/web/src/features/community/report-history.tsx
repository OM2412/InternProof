import { useState } from 'react'
import { useNavigate } from 'react-router'
import { routes } from '../../app/routes'
import { stageReportExcerpt } from '../complaints/import-handoff'
import { redactText } from '../complaints/incident'
import { categoryLabels, reportLabels, reportStates } from '../../../../contracts/v1/reports.ts'
import type { PublicCampaign, ReportDetail, ReportPage, ReportState } from '../../../../contracts/v1/reports.ts'
import type { ReportClient } from '../../../../contracts/v1/report-client.ts'
import { Button } from '../../shared/ui/controls'
import { Badge, Card } from '../../shared/ui/feedback'

export type RunReportAction = <T>(work: () => Promise<T>) => Promise<T>

function Details({ item }: { item: ReportDetail }) {
  const { report } = item
  return <><h3>{report.label}</h3><Badge>{reportLabels[report.state]}</Badge>
    <p>{categoryLabels[report.category]} · {report.target === 'company' ? 'Company named by reporter, not verified' : 'Recruitment campaign as reported'}</p>
    {report.opportunityUrl && <p className="muted">Listing URL: {report.opportunityUrl}</p>}
    <pre>{report.description}</pre><h4>Private evidence</h4><pre>{report.evidence ?? 'No excerpt supplied.'}</pre>
    <p>{report.evidenceReviewed ? 'Evidence examined by a moderator; not an official finding.' : 'No evidence review recorded for this decision.'}</p>
    <p>{report.publishedCampaignId ? 'This report contributes to public campaign counts; its details remain private.' : 'This report is not included in public counts.'}</p>
    <h4>Audit history</h4><ol>{item.history.map((event, index) => <li key={index}>
      <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time> · {event.action} · {reportLabels[event.state]}{event.publishedCampaignId && ' · Included in public counts'}{event.evidenceReviewed && ' · Evidence examined'}{event.note && <pre>{event.note}</pre>}
    </li>)}</ol>{item.challengeOpen && <p>There is an open correction or appeal.</p>}</>
}

function ComplaintImport({ excerpt }: { excerpt: string }) {
  const navigate = useNavigate()
  const [approved,setApproved] = useState(false)
  return <details><summary>Copy this excerpt to private complaint assistance</summary><div className="community-stack">
    <p>Only this redacted excerpt is copied into a new temporary draft. No report ID, URL, label, description, or moderator notes are carried over. Opening the draft does not send anything.</p>
    <pre>{redactText(excerpt)}</pre><label><input type="checkbox" checked={approved} onChange={(event) => setApproved(event.currentTarget.checked)} /> I consent to copying this excerpt only.</label>
    <Button variant="secondary" disabled={!approved} onClick={() => {
      if (stageReportExcerpt(excerpt,approved)) void navigate(routes.complaints.path)
    }}>Import into new private draft</Button>
  </div></details>
}

export function ReportHistory({ api, run, busy, moderation = false, catalog = [] }: {
  api: ReportClient; run: RunReportAction; busy: boolean; moderation?: boolean; catalog?: PublicCampaign[]
}) {
  const [filter, setFilter] = useState('pending')
  const [page, setPage] = useState<ReportPage>()
  const [detail, setDetail] = useState<ReportDetail>()

  function load(after?: string) {
    void run(() => moderation ? api.queue(filter, after) : api.history(after)).then((value) => {
      setPage((previous) => after && previous ? { ...value, items: [...previous.items, ...value.items] } : value)
      if (!after) setDetail(undefined)
    }).catch(() => {})
  }
  function show(id: string) { void run(() => moderation ? api.review(id) : api.report(id)).then(setDetail).catch(() => {}) }
  return <Card className="community-stack"><h2>{moderation ? 'Authorized moderation queue' : 'Private report history'}</h2>
    <div className="community-actions">{moderation && <label>Status <select value={filter} disabled={busy} onChange={(event) => { setFilter(event.currentTarget.value); setPage(undefined); setDetail(undefined) }}>
      {[...reportStates, 'challenged', 'all'].map((state) => <option key={state} value={state}>{state in reportLabels ? reportLabels[state as ReportState] : state === 'challenged' ? 'Open correction or appeal' : 'All'}</option>)}
    </select></label>}
    <Button variant="secondary" disabled={busy} onClick={() => load()}>{page ? 'Refresh' : 'Load'} {moderation ? 'queue' : 'history'}</Button></div>
    {page && (page.items.length ? <ul className="community-campaigns">{page.items.map((report) => <li key={report.id}>
      <Button variant="quiet" disabled={busy} onClick={() => show(report.id)}>{report.label} · {reportLabels[report.state]}</Button>
    </li>)}</ul> : <p>No reports match this view.</p>)}
    {page?.next && <Button variant="secondary" disabled={busy} onClick={() => load(page.next ?? undefined)}>Load more</Button>}
    {detail && <section className="community-stack" aria-label="Report detail"><Details item={detail} />
      {!moderation && detail.report.evidence && <ComplaintImport key={detail.report.id} excerpt={detail.report.evidence} />}
      {moderation ? <form key={`${detail.report.id}:${detail.report.version}`} className="community-stack" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const id = detail.report.id
        void run(async () => {
          await api.moderate(id, { version: detail.report.version, state: String(form.get('state')) as ReportState,
            evidenceReviewed: form.get('evidence') === 'on', note: String(form.get('note') ?? ''), publishCampaignId: String(form.get('campaign') ?? '') || null })
          setDetail(await api.review(id)); setPage(await api.queue(filter))
        }).catch(() => {})
      }}>
        <p>Review the source before marking evidence examined. Publish only into a vetted, neutrally named catalog campaign. Reopening removes the report from public counts.</p>
        <label>Next state <select name="state">{(detail.report.state === 'under_review' ? ['reviewed', 'rejected', 'corrected'] : ['under_review']).map((state) => <option key={state} value={state}>{reportLabels[state as ReportState]}</option>)}</select></label>
        <label className="field">Decision note (visible to reporter)<textarea name="note" required maxLength={1000} rows={3} /></label>
        {detail.report.state === 'under_review' && <><label><input type="checkbox" name="evidence" disabled={!detail.report.evidence} /> I examined the supplied evidence</label>
          <label>Public campaign (optional) <select name="campaign" disabled={detail.report.category === 'campaign_correction'}><option value="">Keep private</option>{catalog.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select></label></>}
        <Button type="submit" disabled={busy}>Record moderation decision</Button>
      </form> : !detail.challengeOpen && detail.report.state !== 'under_review' && <form key={detail.report.id} className="community-stack" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        if (form.get('consent') !== 'on') return
        const id = detail.report.id
        void run(async () => {
          await api.challenge(id, { kind: form.get('kind') === 'appeal' ? 'appeal' : 'correction', description: String(form.get('description') ?? '') })
          setDetail(await api.report(id))
        }).catch(() => {})
      }}>
        <h4>Request a correction or appeal</h4><label>Request type <select name="kind"><option value="correction">Correction</option>{detail.report.state !== 'pending' && <option value="appeal">Appeal a decision</option>}</select></label>
        <label className="field">Reason, with private details removed<textarea name="description" required minLength={12} maxLength={1000} rows={3} /></label>
        <label><input name="consent" type="checkbox" required /> Send the request to moderation</label><Button type="submit" disabled={busy}>Confirm request</Button>
      </form>}
    </section>}
  </Card>
}
