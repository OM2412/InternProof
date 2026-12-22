import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Field } from '../../shared/ui/controls'
import { Badge } from '../../shared/ui/feedback'
import { applicationStatuses, statusLabels } from './application'
import type { ApplicationDraft, ApplicationRecord, ApplicationStatus } from './application'
import { LocalTime } from './workspace-ui'

function StatusOptions() {
  return <>{applicationStatuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}</>
}

export function ApplicationForm({ application, pending, onSave, onCancel }: {
  application?: ApplicationRecord
  pending: boolean
  onSave: (draft: ApplicationDraft) => void
  onCancel: () => void
}) {
  const id = useId()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const value = (name: string) => String(fields.get(name) ?? '')
    onSave({ company: value('company'), position: value('position'), sourceUrl: value('sourceUrl'), deadline: value('deadline'), status: value('status') as ApplicationStatus, notes: value('notes') })
  }
  return (
    <form className="workspace-stack" onSubmit={submit}>
      <Field label="Company" name="company" defaultValue={application?.company} maxLength={150} required />
      <Field label="Position" name="position" defaultValue={application?.position} maxLength={150} required />
      <Field label="Source URL" name="sourceUrl" type="url" defaultValue={application?.sourceUrl} maxLength={2048} hint="Optional. Paste a full HTTP or HTTPS URL." />
      <Field label="Deadline" name="deadline" type="date" defaultValue={application?.deadline} />
      <div className="field"><label htmlFor={`${id}-status`}>Application stage</label><select id={`${id}-status`} name="status" defaultValue={application?.status ?? 'saved'}><StatusOptions /></select></div>
      <div className="field"><label htmlFor={`${id}-notes`}>Private notes</label><textarea id={`${id}-notes`} name="notes" rows={4} maxLength={5000} defaultValue={application?.notes} aria-describedby={`${id}-hint`} /><p className="field__hint" id={`${id}-hint`}>Stored in this browser and included in personal data exports.</p></div>
      <div className="workspace-actions"><Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save application'}</Button><Button variant="quiet" disabled={pending} onClick={onCancel}>Cancel</Button></div>
    </form>
  )
}

function MoveApplication({ application, pending, onMove }: { application: ApplicationRecord; pending: boolean; onMove: (status: ApplicationStatus) => void }) {
  const [status, setStatus] = useState(application.status)
  const id = useId()
  return (
    <form className="workspace-move" onSubmit={(event) => { event.preventDefault(); if (status !== application.status) onMove(status) }}>
      <div className="field"><label htmlFor={id}>Move to</label><select id={id} value={status} onChange={(event) => setStatus(event.currentTarget.value as ApplicationStatus)}><StatusOptions /></select></div>
      <Button variant="secondary" type="submit" disabled={pending || status === application.status}>Move</Button>
    </form>
  )
}

export function ApplicationCard({ application, heading, pending, onEdit, onArchive, onDelete, onMove }: {
  application: ApplicationRecord
  heading: 'h3' | 'h4'
  pending: boolean
  onEdit: () => void
  onArchive: () => void
  onDelete: () => void
  onMove?: (status: ApplicationStatus) => void
}) {
  const { position, company, sourceUrl, deadline, archivedAt, history, notes, status } = application
  const Heading = heading
  const id = useId()
  const name = `${position} at ${company}`
  return <article className="workspace-application" aria-labelledby={id}>
    <header><Heading id={id}>{position}</Heading><p className="muted">{company}</p></header>
    <div className="workspace-actions"><Badge>{statusLabels[status]}</Badge>{archivedAt && <Badge>Archived</Badge>}</div>
    <div className="workspace-application__metadata">
      <p>{deadline ? <>Due <LocalTime value={deadline} /></> : 'No deadline'}</p>
      {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer">Open source (new tab)</a>}
    </div>
    {onMove && <MoveApplication key={status} application={application} pending={pending} onMove={onMove} />}
    <div className="workspace-actions">
      <Button variant="secondary" disabled={pending} aria-label={`Edit ${name}`} onClick={onEdit}>Edit</Button>
      <Button variant="quiet" disabled={pending} aria-label={`${archivedAt ? 'Restore' : 'Archive'} ${name}`} onClick={onArchive}>{archivedAt ? 'Restore' : 'Archive'}</Button>
      <Button variant="quiet" disabled={pending} aria-label={`Delete ${name}`} onClick={onDelete}>Delete</Button>
    </div>
    <details className="workspace-disclosure">
      <summary>Notes and status history</summary>
      <div className="workspace-stack workspace-disclosure__body">
        <p className="workspace-notes">{notes || 'No private notes.'}</p>
        <ol className="workspace-status-history">{history.map(({ at, from, to }, index) => <li key={index}><span>{from ? `${statusLabels[from]} → ${statusLabels[to]}` : `Added as ${statusLabels[to]}`}</span> <LocalTime value={at} /></li>)}</ol>
      </div>
    </details>
  </article>
}
