import { useState } from 'react'
import type { ReportClient } from '../../../../contracts/v1/report-client.ts'
import { feedbackDraft } from '../../../../contracts/v1/research-validation.ts'
import type { FeedbackDraft, FeedbackRecord, SubjectRef } from '../../../../contracts/v1/research.ts'
import { Button } from '../../shared/ui/controls'
import { Badge, Card } from '../../shared/ui/feedback'
import type { RunReportAction } from './report-history'

export function ResearchFeedback({ api, run, busy, subject, moderator = false }: {
  api: ReportClient; run: RunReportAction; busy: boolean; subject: SubjectRef | null; moderator?: boolean
}) {
  const [preview, setPreview] = useState<FeedbackDraft>()
  const [consent, setConsent] = useState(false)
  const [message, setMessage] = useState('')
  const [page, setPage] = useState<{ items: FeedbackRecord[]; next: string | null }>()
  const [entered, setEntered] = useState<{ kind: FeedbackDraft['kind']; body: string }>({ kind: 'correction', body: '' })

  function load(after?: string) {
    void run(() => api.research.feedback(moderator, after)).then((next) => {
      setPage((old) => after && old ? { ...next, items: [...old.items,...next.items] } : next)
    }).catch(() => {})
  }
  return <Card className="community-stack"><h2>{moderator ? 'Research response and correction queue' : 'Company responses and profile corrections'}</h2>
    <p>Responses and correction requests are private. A response is not proof of company representation. Moderators can accept a request for follow-up without publishing it or changing evidence automatically.</p>
    {!moderator && subject && (!preview ? <form className="community-stack" onSubmit={(event) => {
      event.preventDefault()
      const value = feedbackDraft({ ...entered, subject, operationId: crypto.randomUUID(), consent: true })
      if (!value) { setMessage('Enter at least 12 characters and remove links, personal contact details and credentials.'); return }
      setPreview(value); setConsent(false); setMessage('')
    }}>
      <label>Request type <select value={entered.kind} onChange={(event) => setEntered({ ...entered, kind: event.currentTarget.value === 'company_response' ? 'company_response' : 'correction' })}>
        <option value="correction">Request a correction</option><option value="company_response">Submit a company response for review</option></select></label>
      <label className="field">Response or correction, with private details removed<textarea value={entered.body} onChange={(event) => setEntered({ ...entered, body: event.currentTarget.value })} minLength={12} maxLength={1500} rows={5} required /></label>
      <Button type="submit" disabled={busy}>Review before sending</Button>
    </form> : <section className="community-stack" aria-label="Confirm research request"><h3>Review private request</h3>
      <p>{preview.kind === 'correction' ? 'Correction' : 'Company response'} for this {preview.subject.type} profile.</p><pre>{preview.body}</pre>
      <label><input type="checkbox" disabled={busy} checked={consent} onChange={(event) => setConsent(event.currentTarget.checked)} /> Send these exact details to moderators</label>
      <div className="community-actions"><Button disabled={busy || !consent} onClick={() => {
        if (!consent) return
        void run(() => api.research.submitFeedback(preview)).then((record) => {
          setEntered({ kind: 'correction', body: '' }); setPreview(undefined); setConsent(false); setMessage(`Request received (${record.id}).`)
        }).catch(() => {})
      }}>Confirm and send</Button><Button variant="secondary" disabled={busy} onClick={() => setPreview(undefined)}>Back to edit</Button></div>
    </section>)}
    {!moderator && !subject && <p>To submit a new request, open a company or campaign profile and use its response link.</p>}
    <p role="status">{message}</p>
    <Button variant="secondary" disabled={busy} onClick={() => load()}>{page ? 'Refresh' : 'Load'} {moderator ? 'moderation queue' : 'my requests'}</Button>
    {page && !page.items.length && <p>No requests in this view.</p>}
    {page?.items.map((item) => <details key={`${item.id}:${item.version}`}><summary>{item.kind === 'correction' ? 'Correction' : 'Company response'} · {item.status} · {new Date(item.createdAt).toLocaleDateString()}</summary>
      <div className="community-stack"><p>{item.subject.type}: {item.subject.id}</p><Badge>{item.status}</Badge><pre>{item.body}</pre>
        {item.note && <><h4>Moderator note</h4><pre>{item.note}</pre></>}
        {moderator && item.status === 'pending' && <form className="community-stack" onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          void run(() => api.research.reviewFeedback(item.id,{ version:item.version,status:form.get('status') === 'accepted' ? 'accepted' : 'rejected',note:String(form.get('note') ?? '') })).then((saved) => {
            setPage((old) => old && { ...old, items: old.items.map((row) => row.id === saved.id ? saved : row) })
          }).catch(() => {})
        }}><label>Disposition <select name="status"><option value="accepted">Accept for follow-up</option><option value="rejected">Reject request</option></select></label>
          <label className="field">Decision note (shown to requester)<textarea name="note" required maxLength={1000} rows={3} /></label>
          <Button type="submit" disabled={busy}>Record decision</Button></form>}
      </div></details>)}
    {page?.next && <Button variant="secondary" disabled={busy} onClick={() => load(page.next ?? undefined)}>Load more</Button>}
  </Card>
}
