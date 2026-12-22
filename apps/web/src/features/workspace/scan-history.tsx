import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { routes } from '../../app/routes'
import { Button, ButtonLink } from '../../shared/ui/controls'
import { Alert, Card, EmptyState } from '../../shared/ui/feedback'
import type { ScanRecord } from './repository'
import { FindingBadge, ScanResult } from './scan-result'
import { useWorkspace } from './workspace-context'
import { WorkspaceData, WorkspaceIntro, LocalTime } from './workspace-ui'
import { newestScans } from './workspace-summary'

function preview(source: string) {
  const first = source.trim().replace(/\s+/gu, ' ')
  const excerpt = Array.from(first.slice(0, 240)).slice(0, 110).join('')
  return first.length > excerpt.length ? `${excerpt}…` : excerpt
}

export function ScanLinks({ scans }: { scans: ScanRecord[] }) {
  return <ul className="workspace-records">{scans.map((scan) => (
    <li className="workspace-record" key={scan.id}>
      <Link to={`${routes.history.path}?scan=${scan.id}`}>{preview(scan.source)}</Link>
      <div className="workspace-actions"><FindingBadge kind={scan.analysis.kind} /><LocalTime value={scan.scannedAt} /></div>
    </li>
  ))}</ul>
}

function HistoryEntry({ scan, selected }: { scan: ScanRecord; selected: boolean }) {
  const { write } = useWorkspace()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const [notice, setNotice] = useState('')

  async function toggleSaved() {
    setError(false)
    setPending(true)
    try {
      await write((repository) => repository.saveOpportunity(scan.id, !scan.saved))
      setNotice(scan.saved ? 'Removed from saved opportunities.' : 'Saved to opportunities.')
    } catch { setError(true) } finally { setPending(false) }
  }

  return (
    <details className="workspace-disclosure" open={selected || undefined}>
      <summary><span>{preview(scan.source)}</span><span className="workspace-actions"><FindingBadge kind={scan.analysis.kind} /><LocalTime value={scan.scannedAt} />{scan.saved && <span>Saved</span>}</span></summary>
      <div className="workspace-stack workspace-disclosure__body">
        <ScanResult source={scan.source} analysis={scan.analysis} />
        {error && <Alert tone="danger" announce="assertive" title="Could not update this scan">Reload the history and try again.</Alert>}
        <div className="workspace-actions">
          <Button variant="secondary" disabled={pending} onClick={() => void toggleSaved()}>{scan.saved ? 'Remove from saved opportunities' : 'Save opportunity'}</Button>
          <span className="muted" role="status">{pending ? 'Updating…' : notice}</span>
        </div>
      </div>
    </details>
  )
}

export function HistoryPage() {
  const [params] = useSearchParams()
  const selected = params.get('scan')
  return (
    <div className="workspace-page">
      <WorkspaceIntro label="History" title="Scan history">Reopen a result or save an opportunity to the dashboard. This history is only available in this browser profile.</WorkspaceIntro>
      <div className="workspace-actions"><ButtonLink to={routes.reviews.path}>New scan</ButtonLink><ButtonLink variant="secondary" to={routes.data.path}>Manage local data</ButtonLink></div>
      <WorkspaceData>{({ scans }) => {
        if (!scans.length) return <EmptyState title="No scans yet" description="Your history will appear here after your first scan is stored locally." />
        return <Card className="workspace-stack">{newestScans(scans).map((scan) => <HistoryEntry key={scan.id} scan={scan} selected={selected === String(scan.id)} />)}</Card>
      }}</WorkspaceData>
    </div>
  )
}
