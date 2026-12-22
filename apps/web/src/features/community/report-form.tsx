import { useState } from 'react'
import { categories, categoryLabels } from '../../../../contracts/v1/reports.ts'
import type { PublicCampaign, ReportDraft, ReportRecord, ReportSubmission } from '../../../../contracts/v1/reports.ts'
import { reportDraft } from '../../../../contracts/v1/report-validation.ts'
import { Button, Field } from '../../shared/ui/controls'
import { Alert, Card } from '../../shared/ui/feedback'

export function ReportForm({ catalog, correction, submit, busy }: {
  catalog: PublicCampaign[]; correction?: PublicCampaign; submit: (input: ReportSubmission) => Promise<ReportRecord>; busy: boolean
}) {
  const [preview, setPreview] = useState<ReportDraft>()
  const [consent, setConsent] = useState(false)
  const [operation, setOperation] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<ReportRecord>()
  const [formKey, setFormKey] = useState(0)
  return <Card className="community-stack"><h2>{correction ? 'Request a campaign correction' : 'Prepare a private report'}</h2>
    <p>Describe what happened without asserting who operated the campaign. Enter only a public listing URL without query parameters, and omit identities, sign-in details, codes, and private form text.</p>
    {receipt && <Alert tone="success" title="Report received" announce="polite">Reference {receipt.id}. View its status in Private history. Nothing was submitted to an authority.</Alert>}
    <form key={formKey} hidden={!!preview} className={preview ? undefined : 'community-stack'} onSubmit={(event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const input = (key: string) => String(form.get(key) ?? '').trim()
      const report = reportDraft({ target: correction ? 'campaign' : input('target'), label: correction?.label ?? input('label'), opportunityUrl: input('url') || null,
        category: correction ? 'campaign_correction' : input('category'), description: input('description'), evidence: input('evidence') || null,
        publicCampaignId: correction?.id ?? (input('campaign') || null) })
      if (!report) { setError('Use a public listing URL without query parameters and describe the concern in at least 12 characters. Remove credentials, email addresses, links in free text, or private information.'); return }
      setError(''); setConsent(false); setPreview(report); setOperation(crypto.randomUUID()); setReceipt(undefined)
    }}>
      {!correction && <><label>Identity referred to <select name="target"><option value="campaign">Recruitment campaign</option><option value="company">Company named in listing</option></select></label>
        <Field label="Company or campaign name (private)" name="label" required maxLength={120} />
        <label>Link to a catalogued campaign (optional) <select name="campaign"><option value="">None</option>{catalog.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <label>Category <select name="category">{categories.filter((value) => value !== 'campaign_correction').map((value) => <option key={value} value={value}>{categoryLabels[value]}</option>)}</select></label></>}
      {correction && <p>Campaign: <strong>{correction.label}</strong>. A correction request does not establish that you represent a company or change the public data automatically.</p>}
      <Field label="Public opportunity URL (optional)" name="url" type="url" maxLength={1500} />
      <label className="field">Description<textarea name="description" rows={5} minLength={12} maxLength={1500} required /></label>
      <label className="field">Redacted evidence (optional)<textarea name="evidence" rows={3} maxLength={800} /></label>
      <Button type="submit">Review report before sending</Button>
    </form>
    {error && <Alert title="Check report" tone="warning" announce="assertive">{error}</Alert>}
    {preview && <section className="community-stack" aria-label="Confirm report submission">
      <h3>Confirm these private details</h3><dl><dt>Identity as reported</dt><dd>{preview.label} ({preview.target})</dd><dt>Category</dt><dd>{categoryLabels[preview.category]}</dd>
        <dt>Public listing URL</dt><dd>{preview.opportunityUrl ?? 'None'}</dd><dt>Description</dt><dd><pre>{preview.description}</pre></dd><dt>Redacted evidence</dt><dd><pre>{preview.evidence ?? 'None'}</pre></dd>
        <dt>Catalog campaign</dt><dd>{catalog.find(({ id }) => id === preview.publicCampaignId)?.label ?? correction?.label ?? 'None'}</dd></dl>
      <label><input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.currentTarget.checked)} /> I reviewed these fields and consent to sending them to InternProof moderators.</label>
      <div className="community-actions"><Button disabled={busy || !consent} onClick={() => {
        if (!consent) return
        void submit({ operationId: operation, consent: true, report: preview }).then((record) => {
          setReceipt(record); setPreview(undefined); setConsent(false); setFormKey((value) => value + 1)
        }).catch(() => {})
      }}>{busy ? 'Submitting…' : 'Confirm and submit report'}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => { setPreview(undefined); setConsent(false) }}>Back to edit</Button></div>
    </section>}
  </Card>
}
