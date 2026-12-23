import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { createReportClient, reportProblem, ReportRequestError } from '../../../../contracts/v1/report-client.ts'
import type { ReportClient } from '../../../../contracts/v1/report-client.ts'
import type { PublicCampaign } from '../../../../contracts/v1/reports.ts'
import { Button, Field } from '../../shared/ui/controls'
import { Alert, Card } from '../../shared/ui/feedback'
import { OptionalAuthNote, WorkspaceIntro } from '../workspace/workspace-ui'
import { apiOrigin } from '../../app/api-service'
import { optionalApiProblem, optionalApiWakeMessage, useOnline } from '../../app/connection'
import { ReportForm } from './report-form'
import { ReportHistory } from './report-history'
import { ResearchFeedback } from './research-feedback'
import { ResearchEditorPanel } from './research-editor-panel'
import { subjectRef } from '../../../../contracts/v1/research-validation.ts'
import './community.css'

export function ReportsPage() {
  const [params] = useSearchParams()
  const online = useOnline()
  const [catalog, setCatalog] = useState<PublicCampaign[]>([])
  const [available, setAvailable] = useState<boolean>()
  const [failure, setFailure] = useState('')
  const [attempt, retry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [session, setSession] = useState<{ api: ReportClient; account: string }>()
  const subject = subjectRef({ type: params.get('subject'), id: params.get('subjectId') })
  const [tab, setTab] = useState<'submit' | 'history' | 'moderate' | 'response' | 'response-queue' | 'research'>(() => subject ? 'response' : 'submit')
  const correctionId = params.get('campaign')
  const correction = catalog.find(({ id }) => id === correctionId)

  useEffect(() => {
    if (!apiOrigin || !online) return
    const origin = apiOrigin
    const controller = new AbortController()
    setAvailable(undefined); setFailure('')
    void (async () => {
      try {
        const api = createReportClient(origin)
        const status = await api.status(controller.signal)
        if (!status.enabled) { if (!controller.signal.aborted) setAvailable(false); return }
        const campaigns = await api.catalog()
        if (!controller.signal.aborted) { setCatalog(campaigns); setAvailable(true) }
      } catch (error) {
        if (!controller.signal.aborted) { setAvailable(false); setFailure(optionalApiProblem(error, reportProblem(error))) }
      }
    })()
    return () => controller.abort()
  }, [attempt, online])

  async function run<T>(work: () => Promise<T>): Promise<T> {
    setBusy(true); setFailure('')
    try { return await work() }
    catch (error) {
      if (error instanceof ReportRequestError && error.status === 401) setSession(undefined)
      setFailure(optionalApiProblem(error, reportProblem(error))); throw error
    } finally { setBusy(false) }
  }

  return <div className="workspace-page">
    <WorkspaceIntro label="Community reporting" title="Report a recruitment concern privately">Reports don't verify employers or file official complaints.</WorkspaceIntro>
    <OptionalAuthNote>Optional OIDC access; local tools work without sign-up.</OptionalAuthNote>
    <details className="workspace-disclosure">
      <summary>How reporting works</summary>
      <p className="workspace-disclosure__body">A configured identity provider and reporting service are required. Reports stay private unless reviewed and approved for aggregate campaign counts.</p>
    </details>
    {failure && <Alert title="Reporting status" tone="warning" announce="assertive">{failure}</Alert>}
    {apiOrigin && online && available === undefined && <p role="status">{optionalApiWakeMessage}</p>}
    {busy && <p role="status">{optionalApiWakeMessage}</p>}
    {(!apiOrigin || !online || available === false) && <Card className="community-stack"><h2>Reporting is unavailable</h2><p>{!online ? 'Reconnect to open private reporting.' : 'Reporting needs configured identity, database, and service. Guest tools still work.'}</p>
      {apiOrigin && online && <Button variant="secondary" onClick={() => retry((value) => value + 1)}>Retry connection</Button>}</Card>}
    {apiOrigin && online && available && (!session ? <Card><form className="community-stack" onSubmit={(event) => {
      event.preventDefault()
      const origin = apiOrigin
      if (!origin || !online) return
      const form = event.currentTarget
      const token = String(new FormData(form).get('token') ?? '').trim()
      form.reset()
      void run(async () => { const api = createReportClient(origin, token); const account = await api.account(); setSession({ api, account: account.id }) }).catch(() => {})
    }}><h2>Open a private reporting session</h2><p>Use a short-lived API token, not a password, OTP, or ID token.</p>
      <details className="workspace-disclosure"><summary>Token privacy</summary><p className="workspace-disclosure__body">The token stays in memory for this page only and is cleared when you disconnect or leave.</p></details>
      <Field type="password" label="OIDC API access token" name="token" maxLength={8000} autoComplete="off" required /><Button type="submit" disabled={busy}>Connect</Button>
    </form></Card> : <>
      <div className="community-actions" role="group" aria-label="Report tools">
        <Button variant="secondary" aria-pressed={tab === 'submit'} disabled={busy} onClick={() => setTab('submit')}>New report</Button>
        <Button variant="secondary" aria-pressed={tab === 'history'} disabled={busy} onClick={() => setTab('history')}>Private history</Button>
        <Button variant="secondary" aria-pressed={tab === 'moderate'} disabled={busy} onClick={() => setTab('moderate')}>Moderation</Button>
        <Button variant="secondary" aria-pressed={tab === 'response'} disabled={busy} onClick={() => setTab('response')}>Responses and corrections</Button>
        <Button variant="secondary" aria-pressed={tab === 'response-queue'} disabled={busy} onClick={() => setTab('response-queue')}>Review responses</Button>
        <Button variant="secondary" aria-pressed={tab === 'research'} disabled={busy} onClick={() => setTab('research')}>Research desk</Button>
        <Button variant="quiet" disabled={busy} onClick={() => { setSession(undefined); setFailure('') }}>Disconnect</Button>
      </div>
      <p className="muted">Session account: <code>{session.account}</code></p>
      {tab === 'submit' ? correctionId && !correction ? <Alert title="Campaign not found">This correction link is no longer available.</Alert> : <ReportForm key={correctionId ?? 'report'} catalog={catalog} correction={correction} busy={busy} submit={(input) => run(() => session.api.submit(input))} />
        : tab === 'response' || tab === 'response-queue' ? <ResearchFeedback key={tab} api={session.api} run={run} busy={busy} subject={subject} moderator={tab === 'response-queue'} />
        : tab === 'research' ? <ResearchEditorPanel api={session.api} run={run} busy={busy} />
        : <ReportHistory key={tab} api={session.api} run={run} busy={busy} moderation={tab === 'moderate'} catalog={catalog} />}
    </>)}
  </div>
}
