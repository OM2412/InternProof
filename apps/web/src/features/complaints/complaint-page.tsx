import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { routes } from '../../app/routes'
import { Button, ButtonLink, Field } from '../../shared/ui/controls'
import { Alert, Card } from '../../shared/ui/feedback'
import { useWorkspace } from '../workspace/workspace-context'
import { EvidenceStep } from './evidence-step'
import { OfficialHandoff } from './official-handoff'
import { categoryLabels, categories, chronological, complaintText, day, evidencePackage, newIncident, privateText, ready, redactText } from './incident'
import type { Incident, Language } from './incident'
import { takeReportExcerpt } from './import-handoff'
import { complaintStore } from './private-store'
import type { PrivateHistory } from './private-store'
import { downloadPrivateFile } from './download'
import './complaints.css'

export function ComplaintPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const scanId = searchParams.get('scanId')
  const [lang,setLang] = useState<Language>('en')
  const [step,setStep] = useState(0)
  const [draft,setDraft] = useState(newIncident)
  const [history,setHistory] = useState<PrivateHistory>()
  const [storageError,setStorageError] = useState(false)
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const [reviewed,setReviewed] = useState(false)
  const [storageConsent,setStorageConsent] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const imported = useRef(false)
  const importedScan = useRef(false)
  const first = useRef(true)
  const { resource } = useWorkspace()
  const tr = (en: string, hi: string) => lang === 'hi' ? hi : en
  const steps = [tr('Describe','विवरण'),tr('Timeline','घटनाक्रम'),tr('Evidence','साक्ष्य'),tr('Review and hand off','समीक्षा और अगला कदम')]
  const valid = ready(draft)
  const canNext = step === 0 ? draft.narrative.trim().length >= 12 && privateText(draft.narrative,4000)
    : step === 1 ? draft.entries.length > 0 && draft.entries.every((entry) => day(entry.date) && !!entry.detail.trim() && privateText(entry.detail,1000)) : valid

  useEffect(() => {
    let active = true
    if (!imported.current) {
      imported.current = true
      const excerpt = takeReportExcerpt()
      if (excerpt) setDraft({ ...newIncident(),evidence:[{ id:crypto.randomUUID(),origin:'community',text:excerpt,reviewed:false }] })
    }
    const fresh = () => { void complaintStore.load().then((value) => { if (active) { setHistory(value); setStorageError(false) } },() => { if (active) { setStorageError(true); setHistory(undefined) } }) }
    fresh(); window.addEventListener('focus',fresh)
    return () => { active = false; window.removeEventListener('focus',fresh) }
  }, [])
  useEffect(() => {
    if (!scanId || importedScan.current || resource.phase !== 'ready') return
    importedScan.current = true
    const scan = Number.isSafeInteger(Number(scanId))
      ? resource.records.scans.find(({ id }) => id === Number(scanId))
      : undefined
    if (scan?.analysis.evidence) {
      setDraft({ ...newIncident(),evidence:[{ id:crypto.randomUUID(),origin:'scan',text:redactText(scan.analysis.evidence.text),reviewed:false }] })
      setMessage(tr('Scan evidence added. Review it in the Evidence step.','स्कैन का साक्ष्य जोड़ा गया। साक्ष्य चरण में इसकी जाँच करें।'))
    } else {
      setMessage(tr('That scan is no longer in local history. Add evidence manually.','यह स्कैन स्थानीय इतिहास में नहीं है। साक्ष्य स्वयं जोड़ें।'))
    }
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('scanId')
      return next
    }, { replace:true })
  }, [lang,resource,scanId,setSearchParams])
  useEffect(() => { if (first.current) { first.current = false; return }; heading.current?.focus() }, [step])

  function edit(change: Partial<Incident>) { setDraft((prior) => ({ ...prior,...change })); setReviewed(false); setMessage('') }
  function open(value: Incident) { setDraft(value); setReviewed(false); setStep(0); setMessage('') }
  async function save() {
    if (!history?.consent || !reviewed || !valid || busy) return
    setBusy(true); setMessage('')
    try {
      const item = await complaintStore.save(draft,history.consent.generation)
      setDraft(item); setHistory(await complaintStore.load())
      setMessage(tr('Private draft saved on this device. Nothing was submitted.','निजी मसौदा इस डिवाइस पर सहेजा गया। कोई शिकायत दर्ज नहीं हुई।'))
    } catch { setMessage(tr('Could not save. Check privacy settings or reopen the latest draft.','सहेज नहीं सके। गोपनीयता सेटिंग जाँचें या नया मसौदा खोलें।')) }
    finally { setBusy(false) }
  }
  async function enableStorage() {
    if (!storageConsent || busy) return
    setBusy(true)
    try {
      setHistory(await complaintStore.enable(storageConsent)); setStorageError(false); setStorageConsent(false)
      setMessage(tr('Storage enabled. Nothing is saved until you choose Save to private history.','संग्रह चालू है। निजी इतिहास में सहेजने का विकल्प चुनने तक कुछ भी सहेजा नहीं जाएगा।'))
    } catch { setStorageError(true) }
    finally { setBusy(false) }
  }
  const output = valid ? complaintText(draft,lang) : ''

  return <div className="workspace-page complaints" lang={lang}>
    <header className="workspace-intro"><p className="eyebrow">{tr('Workspace / Complaint assistance','कार्यस्थान / शिकायत सहायता')}</p><h1>{tr('Prepare a factual complaint','तथ्यों पर आधारित शिकायत तैयार करें')}</h1>
      <p>{tr('Draft privately; InternProof never files complaints. Submit manually if you choose.','निजी मसौदा बनाएँ; InternProof शिकायत दर्ज नहीं करता। चाहें तो स्वयं जमा करें।')}</p></header>
    <div className="workspace-actions"><label>{tr('Guidance language','मार्गदर्शन की भाषा')} <select value={lang} onChange={(event) => { setLang(event.currentTarget.value as Language); setReviewed(false) }}><option value="en">English</option><option value="hi" lang="hi">हिन्दी</option></select></label>
      <ButtonLink to={routes.privacy.path} variant="secondary">{tr('Privacy and evidence controls','गोपनीयता और साक्ष्य नियंत्रण')}</ButtonLink></div>
    <p className="muted">{tr('Unsaved edits stay in this tab. Enable private storage to keep drafts.','असहेजे बदलाव इसी टैब में रहते हैं। मसौदे रखने के लिए निजी संग्रह चालू करें।')}</p>
    <details className="workspace-disclosure"><summary>How drafts are stored</summary><p className="workspace-disclosure__body">Save or export before leaving. Unsaved edits stay in this tab only. Private history is optional, stays in this browser, and can be revoked in the privacy centre.</p></details>
    {draft.evidence.some(({ origin,reviewed }) => origin === 'community' && !reviewed) && <p role="status">{tr('A selected community excerpt is ready for your review in the Evidence step.','चुना गया समुदाय रिपोर्ट अंश साक्ष्य चरण में समीक्षा के लिए तैयार है।')}</p>}
    <Alert tone="warning" title={tr('Cyber financial fraud: call 1930 promptly','साइबर वित्तीय धोखाधड़ी: तुरंत 1930 पर कॉल करें')}><a href="tel:1930">1930</a> · {tr('Applicable consumer grievances:','लागू उपभोक्ता शिकायतें:')} <a href="tel:1915">1915</a></Alert>
    {storageError && <Alert title={tr('Private history is unavailable','निजी इतिहास उपलब्ध नहीं है')}>{tr('You can still draft and export; imports and private saves are unavailable.','मसौदा और निर्यात कर सकते हैं; आयात और निजी संग्रह उपलब्ध नहीं हैं।')}</Alert>}
    {history && !history.consent && !storageError && <Card className="workspace-stack"><h2>{tr('Optional private storage','वैकल्पिक निजी संग्रह')}</h2>
      <p>{tr('Import text and save reviewed drafts on this device.','टेक्स्ट जोड़ें और जाँचे गए मसौदे इस डिवाइस पर सहेजें।')}</p>
      <details className="workspace-disclosure"><summary>More details</summary><p className="workspace-disclosure__body">Storage is optional. Saved drafts expire 30 days after the last save; revoke permission in the privacy centre.</p></details>
      <label><input type="checkbox" checked={storageConsent} disabled={busy} onChange={(event) => setStorageConsent(event.currentTarget.checked)} /> {tr('I agree to optional storage in this browser','मैं इस ब्राउज़र में वैकल्पिक संग्रह के लिए सहमत हूँ')}</label>
      <Button variant="secondary" disabled={!storageConsent || busy} onClick={() => void enableStorage()}>{tr('Enable private local storage','निजी स्थानीय संग्रह चालू करें')}</Button></Card>}
    <ol className="complaint-steps" aria-label={tr('Wizard steps','मार्गदर्शक चरण')}>{steps.map((item,index) => <li key={item} aria-current={index === step ? 'step' : undefined}>{item}</li>)}</ol>
    <Card className="workspace-stack"><h2 ref={heading} tabIndex={-1}>{step+1}. {steps[step]}</h2>
      {step === 0 && <>
        <label className="field">{tr('Type of concern','चिंता का प्रकार')}<select value={draft.category} onChange={(event) => edit({ category:event.currentTarget.value as Incident['category'] })}>{categories.map((value) => <option key={value} value={value}>{categoryLabels[value][lang === 'hi' ? 1 : 0]}</option>)}</select></label>
        <label className="field">{tr('What happened? Separate facts from suspicions.','क्या हुआ? तथ्यों और संदेह को अलग रखें।')}<textarea rows={5} maxLength={4000} value={draft.narrative} onChange={(event) => edit({ narrative:event.currentTarget.value })} /></label>
        <Button variant="secondary" onClick={() => edit({ narrative:redactText(draft.narrative) })}>{tr('Redact common sensitive patterns','सामान्य संवेदनशील जानकारी हटाएँ')}</Button>
      </>}
      {step === 1 && <>
        <p>{tr('Add dates and observations; mark approximate dates.','तारीखें और देखी गई बातें जोड़ें; अनुमानित तारीख बताएँ।')}</p>
        {draft.entries.map((entry,index) => {
          const update = (change: Partial<typeof entry>) => edit({ entries:draft.entries.map((item) => item.id === entry.id ? { ...item,...change } : item) })
          return <fieldset key={entry.id} className="complaint-evidence workspace-stack"><legend>{tr('Incident','घटना')} {index+1}</legend>
            <Field type="date" label={tr('Date','तारीख')} value={entry.date} onChange={(event) => update({ date:event.currentTarget.value })} />
            <label className="field">{tr('Observed facts','देखे गए तथ्य')}<textarea rows={2} maxLength={1000} value={entry.detail} onChange={(event) => update({ detail:event.currentTarget.value })} /></label>
            <div className="workspace-actions"><Button variant="secondary" onClick={() => update({ detail:redactText(entry.detail) })}>{tr('Redact','जानकारी हटाएँ')}</Button>
              <Button variant="quiet" onClick={() => edit({ entries:draft.entries.filter(({ id }) => id !== entry.id) })}>{tr('Remove incident','घटना हटाएँ')}</Button></div>
          </fieldset>
        })}
        <Button variant="secondary" disabled={draft.entries.length >= 20} onClick={() => edit({ entries:[...draft.entries,{ id:crypto.randomUUID(),date:'',detail:'' }] })}>{tr('Add dated incident','तारीख वाली घटना जोड़ें')}</Button>
      </>}
      {step === 2 && <EvidenceStep language={lang} evidence={draft.evidence} onChange={(evidence) => edit({ evidence })} scans={resource.phase === 'ready' ? resource.records.scans : []} filesEnabled={!!history?.consent && !storageError} />}
      {step < 3 && !canNext && <p className="muted">{tr('Complete this step and review or remove sensitive text before continuing.','आगे बढ़ने से पहले यह चरण पूरा करें और संवेदनशील जानकारी जाँचकर हटाएँ।')}</p>}
      {step === 3 && <>
        <h3>{tr('Chronological timeline','तारीख के अनुसार घटनाक्रम')}</h3><ol>{chronological(draft.entries).map(({ id,date,detail }) => <li key={id}><time dateTime={date}>{date}</time> — {detail}</li>)}</ol>
        <pre className="workspace-evidence" tabIndex={0}>{output}</pre>
        <label><input type="checkbox" checked={reviewed} disabled={!valid || busy} onChange={(event) => setReviewed(event.currentTarget.checked)} /> {tr('I reviewed the draft, removed sensitive details, and understand InternProof does not file complaints.','मैंने मसौदा जाँचा, संवेदनशील जानकारी हटाई और समझता/समझती हूँ कि InternProof शिकायत दर्ज नहीं करता।')}</label>
        <div className="workspace-actions">
          <Button disabled={!reviewed || !valid || busy} onClick={() => downloadPrivateFile('internproof-complaint-draft.txt',output,'text/plain')}>{tr('Download plain-text draft','टेक्स्ट मसौदा डाउनलोड करें')}</Button>
          <Button variant="secondary" disabled={!reviewed || !valid || busy} onClick={() => downloadPrivateFile('internproof-evidence-package.json',evidencePackage(draft,lang,new Date().toISOString()),'application/json')}>{tr('Download evidence package','साक्ष्य पैकेज डाउनलोड करें')}</Button>
          <Button variant="secondary" disabled={!history?.consent || !reviewed || !valid || busy} onClick={() => void save()}>{tr('Save to private history','निजी इतिहास में सहेजें')}</Button>
        </div>
        {!history?.consent && <p className="muted">{tr('Enable private storage before saving, here or in the privacy centre.','सहेजने से पहले गोपनीयता केंद्र में निजी संग्रह चालू करें।')}</p>}
        <OfficialHandoff language={lang} reviewed={reviewed && valid && !busy} value={draft.reference} onChange={(reference) => { setDraft((prior) => ({ ...prior,reference })); setMessage(tr('Reference changed in this draft only. Save to keep it in history.','संदर्भ केवल मसौदे में बदला है। इतिहास में रखने के लिए सहेजें।')) }} />
      </>}
      <div className="workspace-actions"><Button variant="quiet" disabled={step === 0 || busy} onClick={() => { setReviewed(false); setStep(step-1) }}>{tr('Back','पीछे')}</Button>
        {step < 3 && <Button disabled={!canNext || busy} onClick={() => setStep(step+1)}>{tr('Continue','आगे बढ़ें')}</Button>}</div>
      <p role="status">{message}</p>
    </Card>
    <Card className="workspace-stack"><h2>{tr('Private complaint history','निजी शिकायत इतिहास')}</h2>
      <p>{tr('Drafts only; references are unverified. Opening a draft discards unsaved edits.','केवल मसौदे; संदर्भ असत्यापित हैं। मसौदा खोलने पर असहेजे बदलाव हटेंगे।')}</p>
      {!history?.items.length ? <p>{tr('No stored drafts available.','कोई सहेजा मसौदा उपलब्ध नहीं है।')}</p> : <ul className="workspace-records">{history.items.map((item) => <li key={item.id} className="workspace-record">
        <Button variant="secondary" disabled={busy} onClick={() => open(item)}>{categoryLabels[item.category][lang === 'hi' ? 1 : 0]} · {new Date(item.updatedAt).toLocaleString(lang)}</Button>
        {item.reference && <span>{tr('Manual reference, unverified','स्वयं दर्ज संदर्भ, असत्यापित')}: {item.reference.value}</span>}
      </li>)}</ul>}
      <Button variant="quiet" disabled={busy} onClick={() => open(newIncident())}>{tr('Start a new draft','नया मसौदा शुरू करें')}</Button>
    </Card>
  </div>
}
