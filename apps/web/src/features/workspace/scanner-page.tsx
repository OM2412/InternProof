import { useState } from 'react'
import type { ClipboardEvent, FormEvent } from 'react'
import { routes } from '../../app/routes'
import { Button, ButtonLink } from '../../shared/ui/controls'
import { Alert, Card } from '../../shared/ui/feedback'
import { analyzePastedOpportunity } from './analyzer-adapter'
import type { OpportunityAnalysis } from './analyzer-adapter'
import { applyEditorChange, editorDisplay, replaceEditorRange } from './editor-text'
import { ScanResult } from './scan-result'
import { useWorkspace } from './workspace-context'
import { WorkspaceIntro } from './workspace-ui'

const scanLimit = 50_000

type Result = { source: string; analysis: OpportunityAnalysis; id?: number }

export function ReviewPage() {
  const [source, setSource] = useState('')
  const [result, setResult] = useState<Result>()
  const [inputError, setInputError] = useState('')
  const [storageError, setStorageError] = useState('')
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const { resource, write } = useWorkspace()
  const recorded = resource.phase === 'ready' ? resource.records.scans.find(({ id }) => id === result?.id) : undefined

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const inserted = event.clipboardData.getData('text/plain')
    if (!inserted || (!inserted.includes('\r') && !source.includes('\r'))) return
    event.preventDefault()
    const field = event.currentTarget
    const { selectionStart, selectionEnd } = field
    field.setRangeText(editorDisplay(inserted), selectionStart, selectionEnd, 'end')
    setSource(replaceEditorRange(source, selectionStart, selectionEnd, inserted))
    setInputError('')
  }

  async function storeScan(snapshot: Result) {
    setPending(true)
    setStorageError('')
    try {
      const scan = await write((repository) => repository.addScan(snapshot.source, snapshot.analysis))
      setResult({ ...snapshot, id: scan.id })
      setNotice('Scan saved to local history.')
    } catch {
      setStorageError('The analysis is available below, but this scan could not be stored. Check local site storage and try again.')
    } finally { setPending(false) }
  }

  function scan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!source.trim()) { setInputError('Paste an internship description or recruitment message first.'); return }
    if (source.length > scanLimit) { setInputError('Use at most 50,000 UTF-16 characters per scan. Shorten the text and try again.'); return }
    setInputError('')
    try {
      const snapshot = { source, analysis: analyzePastedOpportunity(source) }
      setResult(snapshot)
      setNotice(`Analysis complete: ${snapshot.analysis.kind}.`)
      void storeScan(snapshot)
    } catch {
      setInputError('The text could not be analyzed. Try scanning a shorter excerpt.')
    }
  }

  async function saveOpportunity() {
    if (!recorded) return
    setPending(true)
    setStorageError('')
    try {
      await write((repository) => repository.saveOpportunity(recorded.id, !recorded.saved))
      setNotice(recorded.saved ? 'Removed from saved opportunities. The scan is still in history.' : 'Added to saved opportunities.')
    } catch {
      setStorageError('Could not update saved opportunities. Try again or open scan history.')
    } finally { setPending(false) }
  }

  return (
    <div className="workspace-page">
      <WorkspaceIntro label="Scanner" title="Scan an opportunity">Paste an internship listing, email, or recruitment message to check what it actually says about payment. The scanner can work offline after the app has been loaded and prepared offline.</WorkspaceIntro>
      <Card>
        <form className="workspace-stack" onSubmit={scan}>
          <div className="field">
            <label htmlFor="scan-source">Recruitment text</label>
            <textarea id="scan-source" rows={9} dir="auto" required value={editorDisplay(source)} onPaste={paste}
              onChange={(event) => { setSource(applyEditorChange(source, event.target.value)); setInputError('') }}
              aria-invalid={!!inputError} aria-describedby={inputError ? 'scan-help scan-error' : 'scan-help'} />
            <p className="field__hint" id="scan-help">Analysis runs in this browser. Completed scans, including the pasted text, are kept in local history when storage is available. Remove personal details before scanning if you don’t want them stored.</p>
            {inputError && <p className="field__error" role="alert" id="scan-error">{inputError}</p>}
          </div>
          <div className="workspace-actions"><Button type="submit" disabled={pending}>Analyze text</Button><ButtonLink variant="secondary" to={routes.history.path}>Scan history</ButtonLink><ButtonLink variant="quiet" to={routes.extension.path}>Using the extension?</ButtonLink></div>
        </form>
      </Card>
      <p className="workspace-notice muted" role="status">{notice}</p>
      {storageError && <Alert title="Storage issue" tone="warning" announce="assertive">{storageError}</Alert>}
      {result && <Card className="workspace-stack">
        <h2>Latest scan result</h2>
        <ScanResult source={result.source} analysis={result.analysis} />
        <p className="muted">This finding describes the pasted text. It does not verify a recruiter or company.</p>
        <div className="workspace-actions">
          {recorded && <Button variant="secondary" disabled={pending} onClick={() => void saveOpportunity()}>{recorded.saved ? 'Remove from saved opportunities' : 'Save opportunity'}</Button>}
          {!result.id && storageError && <Button variant="secondary" disabled={pending} onClick={() => void storeScan(result)}>Retry saving scan</Button>}
          {pending && <span className="muted">Updating local storage…</span>}
        </div>
      </Card>}
    </div>
  )
}
