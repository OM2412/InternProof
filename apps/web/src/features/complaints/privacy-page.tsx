import { useEffect, useState } from 'react'
import { routes } from '../../app/routes'
import { Button, ButtonLink } from '../../shared/ui/controls'
import { Dialog } from '../../shared/ui/dialog'
import { Alert, Card } from '../../shared/ui/feedback'
import { downloadPrivateFile } from './download'
import { discardReportExcerpt } from './import-handoff'
import { complaintStore } from './private-store'
import type { PrivateHistory } from './private-store'
import './complaints.css'

export function PrivacyPage() {
  const [data,setData] = useState<PrivateHistory>()
  const [approved,setApproved] = useState(false)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [error,setError] = useState(false)
  const [confirm,setConfirm] = useState<{ id?: string }>()

  useEffect(() => {
    let active = true
    const refresh = () => { void complaintStore.load().then((result) => { if (active) setData(result) },() => { if (active) setError(true) }) }
    refresh(); window.addEventListener('focus',refresh)
    return () => { active = false; window.removeEventListener('focus',refresh) }
  }, [])
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(false); setMessage('')
    try { await action() } catch { setError(true) } finally { setBusy(false) }
  }
  function remove() {
    if (!confirm) return
    void run(async () => {
      if (confirm.id) {
        if (!data?.consent) throw new Error('Missing consent')
        await complaintStore.remove(confirm.id,data.consent.generation)
      } else { await complaintStore.revoke(); discardReportExcerpt() }
      setConfirm(undefined); setData(await complaintStore.load()); setApproved(false)
      setMessage(confirm.id ? 'Stored draft and its evidence deleted.' : 'Complaint records deleted and storage consent revoked.')
    })
  }
  return <div className="workspace-page complaints">
    <header className="workspace-intro"><p className="eyebrow">Workspace / Privacy centre</p><h1>Control your complaint data</h1><p>Complaint information is separate from community reporting and never enters public aggregates.</p></header>
    <div className="workspace-actions"><ButtonLink to={routes.complaints.path}>Open complaint assistance</ButtonLink><ButtonLink to={routes.data.path} variant="secondary">Manage scans and applications</ButtonLink></div>
    <Card className="workspace-stack"><h2>Privacy, reporting, and retention</h2>
      <dl className="workspace-stack">
        <div><dt><strong>Private storage</strong></dt><dd>Drafts are in memory unless you consent and save. Saved drafts use encrypted IndexedDB storage on this origin in this browser profile. The browser holds the encryption key; anyone with access to this unlocked profile or trusted scripts on this origin can read the data. This is not an account vault.</dd></div>
        <div><dt><strong>Evidence and reporting</strong></dt><dd>Imports copy only selected text. File import reads limited plain text on this device; original files are not retained. No upload, analytics, public publication, or submission to an authority is part of this workflow. Opening a portal sends no complaint data.</dd></div>
        <div><dt><strong>Retention and deletion</strong></dt><dd>Stored drafts expire 30 days after their last save and are purged when complaint storage is next opened. While the app is closed, nothing runs to purge them. Delete a single draft or revoke consent and delete all complaint records and the local encryption key. Data already downloaded or shared elsewhere is unaffected.</dd></div>
        <div><dt><strong>Exports</strong></dt><dd>Downloaded files are not encrypted. Keep them private, and only share what you reviewed. The full personal data export includes saved acknowledgement references. The authority-facing evidence package does not.</dd></div>
      </dl>
    </Card>
    <Card className="workspace-stack"><h2>Consent and stored evidence</h2><p role="status">{message || (!data && !error ? 'Checking this browser’s private storage…' : '')}</p>
      {error && !confirm && <Alert tone="warning" title="Could not access private storage" announce="assertive">Use a secure context with browser storage available. If records cannot be read, you can still try deleting all complaint storage.</Alert>}
      {data && !data.consent && !error && <><label><input type="checkbox" checked={approved} onChange={(event) => setApproved(event.currentTarget.checked)} /> I consent to keeping drafts and reviewed excerpts in this browser for up to 30 days after the last save.</label>
        <Button disabled={!approved || busy} onClick={() => void run(async () => { setData(await complaintStore.enable(approved)); setMessage('Private local complaint storage enabled.') })}>Enable private storage</Button></>}
      {data?.consent && <><p>Local consent granted {new Date(data.consent.grantedAt).toLocaleString()}. {data.items.length} stored drafts.</p>
        <Button variant="secondary" disabled={busy} onClick={() => void run(async () => {
          const current = await complaintStore.load()
          if (!current.consent) throw new Error('Consent revoked')
          downloadPrivateFile('internproof-private-complaint-data.json',JSON.stringify({ format:'internproof-complaint-personal-data',version:1,consentGrantedAt:current.consent.grantedAt,drafts:current.items },null,2) + '\n','application/json')
          setData(current); setMessage('Personal data export downloaded.')
        })}>Export my stored complaint data</Button>
        <ul className="workspace-records">{data.items.map((item) => <li key={item.id} className="workspace-record"><strong>{new Date(item.updatedAt).toLocaleString()} · {item.evidence.length} evidence excerpts</strong>
          <details><summary>Review stored evidence</summary>{item.evidence.length ? <ol>{item.evidence.map((entry) => <li key={entry.id}><pre className="workspace-evidence">{entry.text}</pre></li>)}</ol> : <p>No excerpts in this draft.</p>}</details>
          <Button variant="quiet" disabled={busy} onClick={() => setConfirm({ id:item.id })}>Delete this draft and its evidence</Button>
        </li>)}</ul>
      </>}
      {(data?.consent || error) && <Button variant="secondary" disabled={busy} onClick={() => setConfirm({})}>Revoke consent and delete all complaint data</Button>}
    </Card>
    <Dialog open={!!confirm} onOpenChange={() => { if (!busy) setConfirm(undefined) }} title={confirm?.id ? 'Delete this stored draft?' : 'Revoke consent and delete complaint storage?'}>
      <div className="workspace-stack"><p>This cannot be undone. It does not delete local scans, community reports, server copies, or downloaded files.</p>
        {error && <Alert tone="danger" title="Deletion could not be completed" announce="assertive">Check browser storage and try again.</Alert>}
        <div className="workspace-actions"><Button variant="secondary" disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</Button>
          <Button className="workspace-danger" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Confirm local deletion'}</Button></div></div>
    </Dialog>
  </div>
}
