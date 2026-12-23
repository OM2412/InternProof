import { useState } from 'react'
import type { FormEvent } from 'react'
import { createApiClient, SyncError } from '../../../../contracts/v1/client.ts'
import { createSyncSession } from '../../../../contracts/v1/sync.ts'
import type { Copy, Receipt, Resource } from '../../../../contracts/v1/contracts.ts'
import { apiOrigin } from '../../app/api-service'
import { optionalApiProblem, optionalApiWakeMessage, useOnline } from '../../app/connection'
import { Button, Field } from '../../shared/ui/controls'
import { Alert, Card } from '../../shared/ui/feedback'
import { syncSelections } from './sync-selection'
import type { Selection } from './sync-selection'
import { useWorkspace } from './workspace-context'
import { OptionalAuthNote, WorkspaceData, WorkspaceIntro } from './workspace-ui'

type Session = ReturnType<typeof createSyncSession>
const selectionKey = (item: Selection) => `${item.resource}:${item.local}`
const problem = (error: unknown) => optionalApiProblem(error, error instanceof SyncError ? error.message : 'Could not complete the request. Check local storage and try again.')

function RecordSync({ options, session, onExpired }: { options: Selection[]; session: Session; onExpired: () => void }) {
  const [selected, setSelected] = useState('')
  const [approved, setApproved] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [review, setReview] = useState<{ receipt: Receipt | null; copy?: Copy<Resource> }>()
  const [conflict, setConflict] = useState<SyncError>()
  const [remote, setRemote] = useState<Copy<Resource>[]>()
  const [deleteCloud, setDeleteCloud] = useState(false)
  const item = options.find((record) => selectionKey(record) === selected)
  const preview = item?.data ? JSON.stringify(item.data, null, 2) : ''
  const consent = `${selected}:${preview}`

  async function run(work: () => Promise<void>) {
    setBusy(true); setMessage('')
    try { await work() }
    catch (error) {
      if (error instanceof SyncError && error.code === 'expired') onExpired()
      else { setMessage(problem(error)); if (error instanceof SyncError && error.code === 'conflict') setConflict(error) }
    } finally { setBusy(false) }
  }

  function push() {
    if (!item?.data || approved !== consent) return
    void run(async () => {
      const receipt = item.resource === 'applications' ? await session.push('applications', item.local, item.data) : await session.push('scans', item.local, item.data)
      setConflict(undefined); setApproved(''); setReview(undefined); setMessage(`Last acknowledged version: ${receipt.version}. Use server review to check for newer edits.`)
    })
  }

  function inspect() {
    if (!item) return
    void run(async () => {
      try {
        const copy = await session.review(item.resource, item.local)
        setReview({ receipt: copy, copy })
      } catch (error) {
        if (!(error instanceof SyncError) || error.code !== 'not_found') throw error
        setReview({ receipt: conflict?.current ?? null })
      }
    })
  }

  return <Card className="workspace-stack">
    <h2>Choose a local record</h2>
    <div className="field"><label htmlFor="sync-record">Select application or saved scan</label>
      <select id="sync-record" value={selected} disabled={busy} onChange={(event) => {
        setSelected(event.currentTarget.value); setApproved(''); setReview(undefined); setConflict(undefined); setDeleteCloud(false); setMessage('')
      }}>
        <option value="">Choose a record</option>
        {options.map((option) => <option key={selectionKey(option)} value={selectionKey(option)}>{option.title}</option>)}
      </select>
    </div>
    {item && (preview ? <>
      <p className="muted">Only the fields shown here will be sent. Evidence offsets are relative to the excerpt.</p>
      <pre className="workspace-evidence">{preview}</pre>
      <label><input type="checkbox" disabled={busy} checked={approved === consent} onChange={(event) => setApproved(event.currentTarget.checked ? consent : '')} /> I choose to send this exact copy to my private account.</label>
      <div className="workspace-actions"><Button disabled={busy || approved !== consent} onClick={push}>{busy ? 'Working…' : 'Sync reviewed copy'}</Button>
        <Button variant="secondary" disabled={busy} onClick={inspect}>Review server copy</Button></div>
    </> : <Alert tone="warning" title="This selection is local only">This record contains unsupported or potentially sensitive text and will not be uploaded.</Alert>)}
    {item && review && <div className="workspace-stack">
      <h3>Server copy</h3>
      {review.copy ? <pre className="workspace-evidence">{JSON.stringify(review.copy.data, null, 2)}</pre> : <p>No active copy at this record’s server identifier.</p>}
      {conflict && <Button variant="secondary" disabled={busy} onClick={() => void run(async () => {
        await session.resetBase(item.resource, item.local, review.receipt)
        setConflict(undefined); setApproved(''); setMessage('Server version accepted as the next upload base. No copy was uploaded or replaced.')
      })}>Use reviewed version as upload base</Button>}
      {!!review.copy && <><label><input type="checkbox" checked={deleteCloud} disabled={busy} onChange={(event) => setDeleteCloud(event.currentTarget.checked)} /> Delete the reviewed server copy; keep the local record.</label>
        <Button variant="secondary" disabled={busy || !deleteCloud || !!conflict} onClick={() => void run(async () => {
          await session.push(item.resource, item.local, null); setReview(undefined); setDeleteCloud(false); setMessage('Server copy deleted. Your local record remains.')
        })}>Delete server copy</Button></>}
    </div>}
    <p className="muted" role="status">{busy ? optionalApiWakeMessage : message}</p>
    <Button variant="quiet" disabled={busy} onClick={() => void run(async () => {
      const [applications, scans] = await Promise.all([session.list('applications'), session.list('scans')])
      setRemote([...applications.items, ...scans.items])
    })}>View account copies</Button>
    {remote && <details open><summary>Server records (first page of each type) · {remote.length}</summary>{remote.map((copy) => <pre className="workspace-evidence" key={copy.id}>{JSON.stringify(copy.data, null, 2)}</pre>)}</details>}
  </Card>
}

export function SyncPage() {
  const { repository } = useWorkspace()
  const online = useOnline()
  const [session, setSession] = useState<Session>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!apiOrigin || !online) return
    const form = event.currentTarget
    const token = String(new FormData(form).get('token') ?? '').trim()
    form.reset(); setBusy(true); setNotice('')
    try { const client = createApiClient(apiOrigin, token); setSession(createSyncSession(client, await client.account(), repository)) }
    catch (error) { setNotice(problem(error)) }
    finally { setBusy(false) }
  }

  return <div className="workspace-page">
    <WorkspaceIntro label="Optional sync" title="Review what you share">Connect only when needed; approve each copy before syncing.</WorkspaceIntro>
    <OptionalAuthNote>Optional OIDC access; scanning and tracking need no account.</OptionalAuthNote>
    <details className="workspace-disclosure">
      <summary>How sync works</summary>
      <p className="workspace-disclosure__body">A configured API is required. Sync sends only the reviewed fields you approve; disconnecting clears the page session and keeps local records unchanged.</p>
    </details>
    {busy && <p className="muted" role="status">{optionalApiWakeMessage}</p>}
    {notice && <Alert tone="warning" title="Sync status" announce="polite">{notice}</Alert>}
    {!apiOrigin || !online ? <Alert title="Sync unavailable">{!online ? 'Reconnect to sync. Local records stay on this device.' : 'No sync service is configured for this preview.'}</Alert>
      : !session ? <Card><form onSubmit={(event) => void connect(event)} className="workspace-stack">
      <p>Use a short-lived API token, not a password, OTP, or ID token.</p>
      <details className="workspace-disclosure"><summary>Token privacy</summary><p className="workspace-disclosure__body">The token stays in this page’s memory only. It is not saved with local records.</p></details>
      <Field label="OIDC API access token" name="token" type="password" autoComplete="off" maxLength={8000} required />
      <Button type="submit" disabled={busy}>{busy ? 'Checking access…' : 'Connect for this page only'}</Button>
    </form></Card> : <>
      <div className="workspace-actions"><p>Connected account: <code>{session.account.id}</code></p><Button variant="quiet" onClick={() => { setSession(undefined); setNotice('Disconnected. Local data was not changed.') }}>Disconnect</Button></div>
      <WorkspaceData>{(records) => <RecordSync options={syncSelections(records)} session={session} onExpired={() => { setSession(undefined); setNotice('Session expired. Connect with a fresh API access token to retry.') }} />}</WorkspaceData>
    </>}
  </div>
}
