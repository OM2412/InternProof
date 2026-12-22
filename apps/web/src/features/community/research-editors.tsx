import { sourceCategories, sourceLabels } from '../../../../contracts/v1/research.ts'
import type { CampaignProfile, CompanyProfile, PrivateSource, SourceDraft, SubjectRef } from '../../../../contracts/v1/research.ts'
import { Button, Field } from '../../shared/ui/controls'

function formValue(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault()
  const form = new FormData(event.currentTarget)
  return (key: string) => String(form.get(key) ?? '').trim()
}
const aliasList = (input: string) => input.split('\n').map((name) => name.trim()).filter(Boolean)

export function ProfileEditor({ type, company, campaign, busy, saveCompany, saveCampaign }: {
  type: SubjectRef['type']; company?: CompanyProfile; campaign?: CampaignProfile; busy: boolean
  saveCompany: (input: { version: number; name: string; domain: string | null; careersUrl: string | null; aliases: string[] }) => void
  saveCampaign: (input: { version: number; label: string; attribution: CampaignProfile['attribution']; companyId: string | null; aliases: string[] }) => void
}) {
  return <form className="community-stack" onSubmit={(event) => {
    const field = formValue(event)
    if (type === 'company') saveCompany({ version: company?.version ?? 0, name: field('name'), domain: field('domain') || null, careersUrl: field('careers') || null, aliases: aliasList(field('aliases')) })
    else saveCampaign({ version: campaign?.version ?? 0, label: field('name'), attribution: field('attribution') === 'possible_impersonation' ? 'possible_impersonation' : 'unverified',
      companyId: field('company') || null, aliases: aliasList(field('aliases')) })
  }}>
    <h3>{company || campaign ? 'Revise public profile' : 'Create public profile'}</h3><p>These fields are public. Use only safe, neutral labels. Never paste an allegation or personal details into an alias.</p>
    <Field label={type === 'company' ? 'Company display name' : 'Neutral campaign label'} name="name" defaultValue={company?.name ?? campaign?.label} required maxLength={120} />
    {type === 'company' ? <><Field label="Listed domain" name="domain" defaultValue={company?.domain ?? ''} /><Field label="Careers URL on the listed domain" name="careers" type="url" defaultValue={company?.careersUrl ?? ''} /></> : <>
      <Field label="Referenced company profile ID (not proof of affiliation)" name="company" defaultValue={campaign?.company?.id ?? ''} required={!campaign} />
      <label>Attribution <select name="attribution" defaultValue={campaign?.attribution ?? 'unverified'}><option value="unverified">Unverified</option><option value="possible_impersonation">Possible impersonation</option></select></label></>}
    <label className="field">Public aliases, one per line<textarea name="aliases" rows={3} maxLength={1500} defaultValue={(company?.aliases ?? campaign?.aliases ?? []).join('\n')} /></label>
    <Button type="submit" disabled={busy}>Save public profile and audit version</Button>
  </form>
}

export function SourceEditor({ subject, source, busy, save }: { subject: SubjectRef; source?: PrivateSource; busy: boolean; save: (input: SourceDraft) => void }) {
  return <form className="community-stack" onSubmit={(event) => {
    const field = formValue(event)
    const instant = new Date(`${field('observed')}Z`)
    save({ subject, version: source?.version ?? 0, category: field('category') as SourceDraft['category'], url: field('url') || null,
      observedAt: Number.isFinite(instant.valueOf()) ? instant.toISOString() : '', status: field('status') as SourceDraft['status'],
      claim: field('claim') as SourceDraft['claim'], domain: field('domain') || null, reportId: field('report') || null, reviewNote: field('note') })
  }}>
    <h3>{source ? 'Revise source observation' : 'Add source observation'}</h3>
    <p>Verify URLs independently. InternProof does not fetch them. Community records require an eligible report assigned to this campaign; use the private report reference instead of a URL.</p>
    <label>Category <select name="category" defaultValue={source?.category ?? 'registry'}>{sourceCategories.filter((item) => subject.type === 'campaign' || item !== 'community').map((item) => <option key={item} value={item}>{sourceLabels[item]}</option>)}</select></label>
    <Field label="Public HTTPS source URL (not for community)" name="url" type="url" defaultValue={source?.url ?? ''} />
    {subject.type === 'campaign' && <Field label="Private moderated report ID (community only)" name="report" defaultValue={source?.reportId ?? ''} />}
    <Field label="Observed date and time (UTC)" name="observed" type="datetime-local" defaultValue={source?.observedAt.slice(0,19) ?? new Date().toISOString().slice(0,16)} step={1} required />
    <label>Review status <select name="status" defaultValue={source?.status ?? 'pending'}><option value="pending">Pending (private)</option><option value="reviewed">Reviewed (public metadata)</option><option value="inaccessible">Inaccessible (no public link or claim)</option><option value="withdrawn">Withdrawn (private)</option></select></label>
    <label>Structured observation <select name="claim" defaultValue={source?.claim ?? 'reference'}><option value="reference">Reference only</option>
      {subject.type === 'company' ? <option value="official_domain">Official domain (reviewed registry or careers page)</option> : <option value="observed_recruiter_domain">Recruiter domain (reviewed public advisory)</option>}
    </select></label>
    <Field label="Observed domain for structured claims" name="domain" defaultValue={source?.domain ?? ''} />
    <label className="field">Private review note and reason for this revision<textarea name="note" rows={3} required maxLength={1000} /></label>
    <Button type="submit" disabled={busy}>Save observation and audit version</Button>
  </form>
}
