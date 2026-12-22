import type { ReactNode } from 'react'
import { Button } from '../../shared/ui/controls'
import { Alert, LoadingState } from '../../shared/ui/feedback'
import type { WorkspaceRecords } from './repository'
import { useWorkspace } from './workspace-context'
import './workspace.css'

export function WorkspaceIntro({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return <header className="workspace-intro"><p className="eyebrow">Workspace / {label}</p><h1>{title}</h1><p>{children}</p></header>
}

export function OptionalAuthNote({ children }: { children: ReactNode }) {
  return <div className="workspace-auth-note"><span className="workspace-auth-note__badge">Optional OIDC Auth</span><p>{children}</p></div>
}

export function WorkspaceData({ children }: { children: (records: WorkspaceRecords) => ReactNode }) {
  const { resource, refresh } = useWorkspace()
  if (resource.phase === 'loading') return <LoadingState label="Reading this browser’s workspace…" />
  if (resource.phase === 'error') return (
    <Alert tone="danger" title="Could not read workspace storage" announce="assertive">
      <p>Check that this browser allows local site storage, then try again. You can still scan pasted text without saving it.</p>
      <Button variant="secondary" onClick={() => void refresh(true)}>Retry loading</Button>
    </Alert>
  )
  return children(resource.records)
}

const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const dateAndTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function LocalTime({ value }: { value: string }) {
  const day = value.length === 10
  return <time dateTime={value}>{day ? dateOnly.format(new Date(`${value}T00:00:00Z`)) : dateAndTime.format(new Date(value))}</time>
}
