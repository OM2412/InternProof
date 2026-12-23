import { useRef, useState } from 'react'
import type { ClipboardEvent, FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { routes } from '../../app/routes'
import { Button, ButtonLink } from '../../shared/ui/controls'
import { Alert, Card } from '../../shared/ui/feedback'
import { analyzePastedOpportunity } from './analyzer-adapter'
import type { OpportunityAnalysis } from './analyzer-adapter'
import { applyEditorChange, editorDisplay, replaceEditorRange } from './editor-text'
import { ScanResult } from './scan-result'
import { scannerSamples } from './scanner-samples'
import { useWorkspace } from './workspace-context'
import { WorkspaceIntro } from './workspace-ui'

const scanLimit = 50_000

type Result = { source: string; analysis: OpportunityAnalysis; id?: number }

export function ReviewPage() {
  const navigate = useNavigate()
  const textarea = useRef<HTMLTextAreaElement>(null)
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
      setStorageError('Scan is ready, but local storage failed. Check browser storage and retry.')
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

  function loadSample(sample: string) {
    setSource(sample)
    setResult(undefined)
    setInputError('')
    setStorageError('')
    setNotice('')
  }

  async function saveOpportunity() {
    if (!recorded) return false
    if (recorded.saved) return true
    setPending(true)
    setStorageError('')
    try {
      await write((repository) => repository.saveOpportunity(recorded.id, true))
      setNotice('Saved locally.')
      return true
    } catch {
      setStorageError('Could not save locally. Check browser storage and try again.')
      return false
    } finally { setPending(false) }
  }

  async function draftComplaint() {
    if (!recorded) return
    if (await saveOpportunity()) void navigate(`${routes.complaints.path}?scanId=${recorded.id}`)
  }

  function startAnotherScan() {
    setSource('')
    setResult(undefined)
    setInputError('')
    setStorageError('')
    setNotice('')
    textarea.current?.focus()
  }

  return (
    <div className="workspace-page">
      <WorkspaceIntro label="Scanner" title="Scan an opportunity">Paste an offer to check fee and stipend wording.</WorkspaceIntro>
      <Card>
        <form className="workspace-stack" onSubmit={scan}>
          <div className="scanner-samples" role="group" aria-label="Fictional sample offers">
            <span className="field__hint">Fictional samples · load one, then scan.</span>
            <div className="workspace-actions">
              <Button className="scanner-sample" type="button" variant="secondary" onClick={() => loadSample(scannerSamples.refundableFeeTrap)}>Try fee trap</Button>
              <Button className="scanner-sample" type="button" variant="secondary" onClick={() => loadSample(scannerSamples.legitStipendOffer)}>Try stipend offer</Button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="scan-source">Recruitment text</label>
            <textarea ref={textarea} id="scan-source" rows={6} dir="auto" required value={editorDisplay(source)} onPaste={paste}
              onChange={(event) => { setSource(applyEditorChange(source, event.target.value)); setInputError('') }}
              aria-invalid={!!inputError} aria-describedby={inputError ? 'scan-help scan-error' : 'scan-help'} />
            <p className="field__hint" id="scan-help">Scans run locally. Remove personal details before scanning.</p>
            {inputError && <p className="field__error" role="alert" id="scan-error">{inputError}</p>}
          </div>
          <div className="workspace-actions"><Button type="submit" disabled={pending}>Scan wording</Button></div>
          <nav className="scanner-links" aria-label="More scanner options">
            <ButtonLink variant="quiet" to={routes.history.path}>Scan history</ButtonLink>
            <ButtonLink variant="quiet" to={routes.extension.path}>Use the extension</ButtonLink>
          </nav>
          <details className="workspace-disclosure">
            <summary>How scans are stored</summary>
            <p className="workspace-disclosure__body">Analysis runs in this browser. When storage is available, scans—including pasted text—are saved to local history. Manage or delete them in Scan history.</p>
          </details>
        </form>
      </Card>
      <p className="workspace-notice muted" role="status">{notice}</p>
      {storageError && <Alert title="Storage issue" tone="warning" announce="assertive">{storageError}</Alert>}
      {result && <Card className="workspace-stack">
        <h2>Latest scan result</h2>
        <ScanResult source={result.source} analysis={result.analysis} />
        <p className="muted">Findings describe this text only; employers are not verified.</p>
        <aside className="scan-next-step workspace-stack" aria-labelledby="scan-next-step">
          <h3 id="scan-next-step">Suggested Next Step</h3>
          {result.analysis.kind === 'payment demand' ? <>
            <p>Review this redacted excerpt in a private draft; nothing is sent or filed.</p>
            <div className="workspace-actions">
              <Button disabled={pending || !recorded} onClick={() => void draftComplaint()}>Save &amp; draft complaint</Button>
              <Button variant="secondary" disabled={pending || !recorded || recorded.saved} onClick={() => void saveOpportunity()}>{recorded?.saved ? 'Saved locally' : 'Save locally'}</Button>
            </div>
          </> : <>
            <p>Add role details to your tracker, or scan another listing.</p>
            <div className="workspace-actions">
              <ButtonLink to={`${routes.applications.path}?new=1`}>Save to tracker</ButtonLink>
              <Button variant="secondary" onClick={startAnotherScan}>Scan another listing</Button>
            </div>
          </>}
          {pending && <p className="muted" role="status">Saving locally…</p>}
        </aside>
        {!result.id && storageError && <Button variant="secondary" disabled={pending} onClick={() => void storeScan(result)}>Retry saving scan</Button>}
      </Card>}
    </div>
  )
}
