import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Button } from '../../shared/ui/controls'
import { Dialog } from '../../shared/ui/dialog'
import { Alert, EmptyState } from '../../shared/ui/feedback'
import { ApplicationInputError, applicationStatuses, statusLabels } from './application'
import type { ApplicationDraft, ApplicationRecord, ApplicationStatus } from './application'
import { ApplicationCard, ApplicationForm } from './application-controls'
import { DuplicateApplicationError, MissingWorkspaceRecordError } from './repository'
import type { WorkspaceRepository } from './repository'
import { useWorkspace } from './workspace-context'
import { applicationGroups } from './workspace-summary'
import { WorkspaceData, WorkspaceIntro } from './workspace-ui'

type View = 'list' | 'board'
type Editor = { application?: ApplicationRecord }

function Tracker({ applications }: { applications: ApplicationRecord[] }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { write } = useWorkspace()
  const [view, setView] = useState<View>('list')
  const [showArchived, setShowArchived] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(() => searchParams.get('new') === '1' ? {} : null)
  const [deleting, setDeleting] = useState<ApplicationRecord | null>(null)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const resultHeading = useRef<HTMLHeadingElement>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const { active, archived } = applicationGroups(applications)
  const visible = showArchived ? archived : active

  useEffect(() => {
    if (focusRequest) resultHeading.current?.focus()
  }, [focusRequest])
  useEffect(() => {
    if (searchParams.get('new') !== '1') return
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('new')
      return next
    }, { replace: true })
  }, [searchParams,setSearchParams])

  async function run(action: (repo: WorkspaceRepository) => Promise<void>, success: string, after?: () => void) {
    setError('')
    setNotice('')
    setPending(true)
    try {
      await write(action)
      after?.()
      setNotice(success)
    } catch (cause) {
      setError(cause instanceof ApplicationInputError || cause instanceof DuplicateApplicationError || cause instanceof MissingWorkspaceRecordError
        ? cause.message : 'Could not change this application. Check local site storage and try again.')
    } finally { setPending(false) }
  }

  function save(draft: ApplicationDraft) {
    const id = editor?.application?.id
    void run((repository) => id === undefined ? repository.addApplication(draft) : repository.editApplication(id, draft),
      id === undefined ? 'Application added.' : 'Application updated.', () => { setEditor(null); setFocusRequest((value) => value + 1) })
  }

  function openEditor(application?: ApplicationRecord) {
    setError('')
    setEditor({ application })
  }

  function move(item: ApplicationRecord, status: ApplicationStatus) {
    void run((repository) => repository.moveApplication(item.id, status), `Moved application to ${statusLabels[status]}.`, () => setFocusRequest((value) => value + 1))
  }

  function card(item: ApplicationRecord, heading: 'h3' | 'h4') {
    return <li key={item.id}><ApplicationCard application={item} heading={heading} pending={pending}
      onEdit={() => openEditor(item)}
      onDelete={() => { setError(''); setDeleting(item) }}
      onArchive={() => void run((repo) => repo.archiveApplication(item.id, !item.archivedAt), item.archivedAt ? 'Application restored.' : 'Application archived.', () => setFocusRequest((value) => value + 1))}
      onMove={view === 'board' && !item.archivedAt ? (status) => move(item, status) : undefined} /></li>
  }

  const errorAlert = error && <Alert title="Could not save changes" tone="danger" announce="assertive">{error}</Alert>
  return <>
    {(visible.length > 0 || showArchived) && <div className="workspace-actions"><Button disabled={pending} onClick={() => openEditor()}>Add application</Button></div>}
    <div className="workspace-toolbar">
      <div className="workspace-actions" role="group" aria-label="Application scope">
        <Button variant="secondary" aria-pressed={!showArchived} onClick={() => setShowArchived(false)}>Active ({active.length})</Button>
        <Button variant="secondary" aria-pressed={showArchived} onClick={() => setShowArchived(true)}>Archived ({archived.length})</Button>
      </div>
      <div className="workspace-actions" role="group" aria-label="Tracker view">
        <Button variant="secondary" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</Button>
        <Button variant="secondary" aria-pressed={view === 'board'} onClick={() => setView('board')}>Kanban</Button>
      </div>
    </div>
    <p className="workspace-notice muted" role="status">{notice}</p>
    {!editor && !deleting && errorAlert}
    <section className="workspace-stack" aria-labelledby="tracker-results">
      <h2 id="tracker-results" ref={resultHeading} tabIndex={-1}>{showArchived ? 'Archived applications' : 'Active applications'}</h2>
      {!visible.length ? <EmptyState title={showArchived ? 'Nothing archived' : 'No active applications'} description={showArchived ? 'Restore archived applications or delete them permanently.' : 'Track each application’s stage and deadline.'}
        action={!showArchived && <Button disabled={pending} onClick={() => openEditor()}>Add an application</Button>} />
        : view === 'list' ? <ul className="workspace-application-list">{visible.map((item) => card(item, 'h3'))}</ul>
        : <>
          {!showArchived && <p className="muted">Choose a stage, then select Move.</p>}
          <div className="workspace-kanban">{applicationStatuses.map((status) => {
            const lane = visible.filter((item) => item.status === status)
            return <section key={status} className="workspace-lane" aria-labelledby={`lane-${status}`}>
              <h3 id={`lane-${status}`}>{statusLabels[status]} <span>({lane.length})</span></h3>
              {lane.length ? <ul className="workspace-application-list">{lane.map((item) => card(item, 'h4'))}</ul> : <p className="muted">No applications in this stage.</p>}
            </section>
          })}</div>
        </>}
    </section>
    <Dialog open={!!editor} onOpenChange={() => { setEditor(null); setError('') }} title={editor?.application ? 'Edit application' : 'Add application'}>
      {editor && <div className="workspace-stack">{errorAlert}<ApplicationForm key={editor.application?.id ?? 'new'} application={editor.application} pending={pending} onSave={save} onCancel={() => { setEditor(null); setError('') }} /></div>}
    </Dialog>
    <Dialog open={!!deleting} onOpenChange={() => { setDeleting(null); setError('') }} title="Delete application?"
      description={deleting ? `This removes ${deleting.position} at ${deleting.company}, its private notes, and its status history from this browser.` : undefined}>
      {deleting && <div className="workspace-stack">{errorAlert}<div className="workspace-actions">
        <Button variant="secondary" disabled={pending} onClick={() => setDeleting(null)}>Cancel</Button>
        <Button className="workspace-danger" disabled={pending} onClick={() => void run((repo) => repo.deleteApplication(deleting.id), 'Application deleted.', () => { setDeleting(null); setFocusRequest((value) => value + 1) })}>Delete application</Button>
      </div></div>}
    </Dialog>
  </>
}

export function ApplicationPage() {
  return <div className="workspace-page">
    <WorkspaceIntro label="Tracker" title="Application tracker">Track application stages and deadlines in your browser.</WorkspaceIntro>
    <WorkspaceData>{({ applications }) => <Tracker applications={applications} />}</WorkspaceData>
  </div>
}
