import { useState } from 'react'
import type { ReportClient } from '../../../../contracts/v1/report-client.ts'
import type { PrivateSource, ResearchAudit, ResearchDetail, SubjectRef } from '../../../../contracts/v1/research.ts'
import { subjectRef } from '../../../../contracts/v1/research-validation.ts'
import { Button, Field } from '../../shared/ui/controls'
import { Card } from '../../shared/ui/feedback'
import { ProfileEditor, SourceEditor } from './research-editors'
import type { RunReportAction } from './report-history'

export function ResearchEditorPanel({ api, run, busy }: { api: ReportClient; run: RunReportAction; busy: boolean }) {
  const [type,setType] = useState<SubjectRef['type']>('company')
  const [key,setKey] = useState('')
  const [target,setTarget] = useState<SubjectRef>()
  const [detail,setDetail] = useState<ResearchDetail>()
  const [sources,setSources] = useState<PrivateSource[]>([])
  const [source,setSource] = useState<PrivateSource | null>()
  const [versions,setVersions] = useState<ResearchAudit[]>()
  const [message,setMessage] = useState('')
  const client = api.research
  const reset = (ref: SubjectRef, data?: ResearchDetail, items: PrivateSource[] = []) => { setTarget(ref); setDetail(data); setSources(items); setSource(undefined); setVersions(undefined) }
  async function refresh(ref: SubjectRef) {
    const [data,items] = await Promise.all([client.detail(ref),client.sources(ref)])
    reset(ref,data,items)
  }
  function history(kind: 'company' | 'campaign' | 'source', id: string) {
    void run(() => client.audit(kind,id)).then(setVersions).catch(() => {})
  }
  return <Card className="community-stack"><h2>Moderator research desk</h2>
    <p>Access is checked by the API. To revise a record, load its profile ID from the public directory. Create a new profile only after checking for common aliases and domain collisions.</p>
    <form className="community-actions" onSubmit={(event) => {
      event.preventDefault(); const ref = subjectRef({ type,id:key.trim() }); setMessage('')
      if (!ref) { setMessage('Enter a valid profile ID.'); return }
      void run(() => refresh(ref)).catch(() => {})
    }}><label>Profile type <select value={type} onChange={(event) => setType(event.currentTarget.value === 'campaign' ? 'campaign' : 'company')}><option value="company">Company</option><option value="campaign">Campaign</option></select></label>
      <Field label="Profile ID" value={key} onChange={(event) => setKey(event.currentTarget.value)} />
      <Button type="submit" variant="secondary" disabled={busy}>Load existing</Button>
      <Button variant="quiet" disabled={busy} onClick={() => { const id = key.trim() || crypto.randomUUID(); const ref = subjectRef({ type,id }); if (ref) { reset(ref); setKey(id); setMessage('Preparing a new profile. If this ID or domain already exists, load the existing record instead.') } else setMessage('Enter a valid ID or leave it empty to create one.') }}>Prepare new</Button>
    </form>
    <p role="status">{message}</p>
    {target && <><p>Selected {target.type}: <code>{target.id}</code></p>
      <ProfileEditor key={`${target.type}:${target.id}:${detail?.company?.version ?? detail?.campaign?.version ?? 0}`} type={target.type} company={detail?.company} campaign={detail?.campaign} busy={busy}
        saveCompany={(input) => void run(async () => { await client.saveCompany(target.id,input); await refresh(target); setMessage('Company profile saved.') }).catch(() => {})}
        saveCampaign={(input) => void run(async () => { await client.saveCampaign(target.id,input); await refresh(target); setMessage('Campaign profile saved.') }).catch(() => {})} />
      {detail && <><div className="community-actions"><Button disabled={busy} variant="secondary" onClick={() => history(target.type,target.id)}>Profile versions</Button>
        <Button disabled={busy} variant="secondary" onClick={() => setSource(null)}>New source</Button></div>
        <ul className="community-campaigns">{sources.map((item) => <li key={item.id}><strong>{item.category} · {item.status} · v{item.version}</strong>
          <div className="community-actions"><Button disabled={busy} variant="quiet" onClick={() => setSource(item)}>Edit source</Button><Button disabled={busy} variant="quiet" onClick={() => history('source',item.id)}>Source versions</Button></div></li>)}</ul>
        {source !== undefined && <SourceEditor key={source?.id ?? 'new-source'} subject={target} source={source ?? undefined} busy={busy} save={(input) => {
          const id = source?.id ?? crypto.randomUUID()
          void run(async () => { await client.saveSource(id,input); await refresh(target); setMessage('Source revision saved.') }).catch(() => {})
        }} />}</>}
    </>}
    {versions && <section aria-label="Private audit versions"><h3>Private audit versions</h3>{versions.length ? <ol>{versions.map((item) => <li key={item.version}>
      <details><summary>Version {item.version} · {new Date(item.at).toLocaleString()}</summary><pre>{JSON.stringify(item.record,null,2)}</pre></details>
    </li>)}</ol> : <p>No recorded versions yet.</p>}</section>}
  </Card>
}
