import { useId } from 'react'
import type { ReactNode } from 'react'
import { routes } from '../../app/routes'
import { ButtonLink } from '../../shared/ui/controls'
import { Card } from '../../shared/ui/feedback'
import { statusLabels } from './application'
import { ScanLinks } from './scan-history'
import { localDateKey, summarizeWorkspace } from './workspace-summary'
import { LocalTime, WorkspaceData, WorkspaceIntro } from './workspace-ui'

function DashboardPanel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return <section aria-labelledby={id}><Card className="workspace-stack"><h2 id={id}>{title}</h2>{children}</Card></section>
}

export function WorkspacePage() {
  return (
    <div className="workspace-page">
      <WorkspaceIntro label="Student dashboard" title="Your student workspace">Review scans, save offers, and track deadlines in this browser.</WorkspaceIntro>
      <div className="workspace-actions"><ButtonLink to={routes.reviews.path}>Scan an offer</ButtonLink><ButtonLink variant="secondary" to={routes.applications.path}>Track applications</ButtonLink></div>
      <WorkspaceData>{(records) => {
        const { recent, saved, deadlines, activeCount, stages } = summarizeWorkspace(records, localDateKey(new Date()))
        return <div className="workspace-dashboard">
          <DashboardPanel title="Recent scans">
            {recent.length ? <><ScanLinks scans={recent} /><ButtonLink variant="quiet" to={routes.history.path}>View all scans</ButtonLink></> : <p className="muted">No scans yet. Paste an offer to start.</p>}
          </DashboardPanel>
          <DashboardPanel title="Saved opportunities">
            {saved.length ? <ScanLinks scans={saved} /> : <p className="muted">No saved scans. Save a result to revisit it.</p>}
          </DashboardPanel>
          <DashboardPanel title="Upcoming deadlines">
            {deadlines.length ? <ul className="workspace-records">{deadlines.map((item) => <li key={item.id} className="workspace-record"><strong>{item.position} · {item.company}</strong><LocalTime value={item.deadline} /></li>)}</ul> : <p className="muted">No deadlines yet. Add one to an application.</p>}
          </DashboardPanel>
          <DashboardPanel title="Application progress">
            {activeCount ? <><p>{activeCount} {activeCount === 1 ? 'application' : 'applications'} outside the archive</p><dl className="workspace-progress">{stages.map(({ status, count }) => <div key={status}><dt>{statusLabels[status]}</dt><dd>{count}</dd></div>)}</dl></> : <p className="muted">No active applications. Add one to track progress.</p>}
          </DashboardPanel>
        </div>
      }}</WorkspaceData>
    </div>
  )
}
