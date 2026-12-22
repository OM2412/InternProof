import { useState } from 'react'
import { routes } from '../../app/routes'
import { Button, ButtonLink } from '../../shared/ui/controls'
import { Dialog } from '../../shared/ui/dialog'
import { Alert, Card } from '../../shared/ui/feedback'
import { downloadWorkspaceExport } from './data-export'
import { useWorkspace } from './workspace-context'
import { WorkspaceData, WorkspaceIntro } from './workspace-ui'

export function DataPage() {
  const { repository, write } = useWorkspace()
  const [confirm, setConfirm] = useState(false)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function manage(action: 'export' | 'delete') {
    setNotice('')
    setError('')
    setWorking(true)
    try {
      if (action === 'delete') {
        await write((repo) => repo.clear())
        setConfirm(false)
        setNotice('Personal data deleted from this browser.')
      } else {
        downloadWorkspaceExport(await repository.load())
        setNotice('Workspace export download started.')
      }
    } catch {
      setError(action === 'delete' ? 'Could not delete workspace data from this browser.' : 'Could not export workspace data.')
    } finally { setWorking(false) }
  }

  const errorAlert = error && <Alert title={error} tone="danger" announce="assertive">Check local site storage, then try again.</Alert>
  return <div className="workspace-page">
    <WorkspaceIntro label="Local data" title="Manage personal data">Guest records stay in this browser profile. Optional account sync is separate and never sends private notes or original pasted text.</WorkspaceIntro>
    <p className="workspace-notice muted" role="status">{notice}</p>
    {!confirm && errorAlert}
    <WorkspaceData>{({ scans, applications }) => <Card className="workspace-stack">
      <h2>Data in this browser</h2>
      <p>{scans.length} {scans.length === 1 ? 'scan' : 'scans'} and {applications.length} {applications.length === 1 ? 'application' : 'applications'} (including archived).</p>
      <p className="muted">The JSON export includes original pasted text, status history and private notes in plain text. Keep the downloaded file somewhere private.</p>
      <div className="workspace-actions">
        <Button disabled={working} onClick={() => void manage('export')}>Export JSON</Button>
        <ButtonLink variant="secondary" to={routes.sync.path}>Open optional sync</ButtonLink>
        <ButtonLink variant="secondary" to={routes.privacy.path}>Manage private complaint data</ButtonLink>
        <Button variant="secondary" disabled={working} onClick={() => { setError(''); setConfirm(true) }}>Delete local workspace data</Button>
      </div>
    </Card>}</WorkspaceData>
    <Dialog open={confirm} onOpenChange={() => { setConfirm(false); setError('') }} title="Delete local workspace data?"
      description="This permanently removes all scans, saved opportunities, applications, and notes stored by InternProof in this browser. It does not delete private complaint drafts, server copies, or files you already exported.">
      <div className="workspace-stack">{errorAlert}<div className="workspace-actions">
        <Button variant="secondary" disabled={working} onClick={() => { setConfirm(false); setError('') }}>Cancel</Button>
        <Button className="workspace-danger" disabled={working} onClick={() => void manage('delete')}>{working ? 'Deleting…' : 'Delete all data'}</Button>
      </div></div>
    </Dialog>
  </div>
}
