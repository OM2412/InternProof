import { useState } from 'react'
import { Button } from '../../shared/ui/controls'
import type { ScanRecord } from '../workspace/repository'
import { attachmentAccept, readTextAttachment } from './attachments'
import { maxEvidence, maxEvidenceText, privateText, redactText } from './incident'
import type { Evidence, Language } from './incident'

export function EvidenceStep({ language, evidence, onChange, scans, filesEnabled }: {
  language: Language; evidence: Evidence[]; onChange: (items: Evidence[]) => void; scans: ScanRecord[]; filesEnabled: boolean;
}) {
  const [selected, setSelected] = useState('')
  const [consent, setConsent] = useState(false)
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState('')
  const tr = (en: string, hi: string) => language === 'hi' ? hi : en
  const scan = scans.find((item) => String(item.id) === selected)
  const excerpt = scan?.analysis.evidence?.text
  const full = evidence.length >= maxEvidence
  function add(origin: Evidence['origin'], text = '') { if (!full) onChange([...evidence,{ id:crypto.randomUUID(),origin,text,reviewed:false }]) }
  const origins: Record<Evidence['origin'],string> = {
    manual:tr('Manual excerpt','स्वयं जोड़ा गया अंश'), scan:tr('Selected scan excerpt','चुना गया स्कैन अंश'),
    community:tr('Private community report excerpt','निजी समुदाय रिपोर्ट का अंश'), file:tr('Local text file excerpt','स्थानीय टेक्स्ट फ़ाइल का अंश'),
  }
  return <div className="workspace-stack">
    <p>{tr('Evidence is optional. Remove credentials, verification codes, full card or bank numbers, personal contact details, and unnecessary identity documents. Automatic redaction is only a starting point.', 'साक्ष्य वैकल्पिक हैं। पासवर्ड, सत्यापन कोड, पूरे कार्ड या बैंक नंबर, निजी संपर्क और अनावश्यक पहचान दस्तावेज़ हटाएँ। स्वचालित संपादन के बाद भी खुद जाँचें।')}</p>
    <Button variant="secondary" disabled={full || working} onClick={() => add('manual')}>{tr('Add text evidence','टेक्स्ट साक्ष्य जोड़ें')}</Button>
    <details><summary>{tr('Import an excerpt from a scan','स्कैन से अंश चुनें')}</summary>
      <div className="workspace-stack"><label className="field">{tr('Scan with a matched excerpt','मेल खाने वाले अंश का स्कैन')}<select value={selected} disabled={working} onChange={(event) => { setSelected(event.currentTarget.value); setConsent(false) }}>
        <option value="">{tr('Choose a scan','स्कैन चुनें')}</option>{scans.filter((item) => !!item.analysis.evidence).map((item) => <option key={item.id} value={item.id}>#{item.id} · {item.scannedAt.slice(0,10)}</option>)}
      </select></label>
      {excerpt && <><pre className="workspace-evidence">{redactText(excerpt)}</pre><label><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.currentTarget.checked)} /> {tr('Copy only this excerpt into this private draft','केवल इस अंश को निजी मसौदे में कॉपी करें')}</label>
        <Button variant="secondary" disabled={!consent || working || full || excerpt.length > maxEvidenceText} onClick={() => { if (consent) { add('scan',redactText(excerpt)); setSelected(''); setConsent(false) } }}>{tr('Import selected excerpt','चुना अंश जोड़ें')}</Button></>}
      </div>
    </details>
    <p>{tr('To import a private community excerpt, use the consent control in your own Community reports history. The draft will not receive the report ID or moderator notes.', 'निजी समुदाय रिपोर्ट का अंश जोड़ने के लिए अपने रिपोर्ट इतिहास में सहमति दें। रिपोर्ट आईडी या मॉडरेटर के नोट मसौदे में नहीं आएँगे।')}</p>
    <label className="field">{tr('Import one local .txt or .log file (UTF-8, up to 16 KiB)','एक स्थानीय .txt या .log फ़ाइल जोड़ें (UTF-8, अधिकतम 16 KiB)')}
      <input type="file" accept={attachmentAccept} disabled={!filesEnabled || working || full} onChange={(event) => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (!file) return
        setWorking(true); setMessage('')
        void readTextAttachment(file,filesEnabled).then((text) => add('file',text),() => setMessage(tr('File refused. Use a UTF-8 text file within the limit, without active markup.','फ़ाइल अस्वीकार हुई। सीमा के भीतर साधारण UTF-8 टेक्स्ट फ़ाइल चुनें।'))).finally(() => setWorking(false))
      }} />
    </label>
    {!filesEnabled && <p className="muted">{tr('File import is disabled until private local storage is enabled. Remote uploads are never available.','निजी स्थानीय संग्रह चालू होने तक फ़ाइल आयात बंद है। सर्वर पर अपलोड उपलब्ध नहीं है।')}</p>}
    <p role="status">{message}</p>
    {evidence.map((item,index) => {
      const update = (next: Evidence) => onChange(evidence.map((entry) => entry.id === item.id ? next : entry))
      return <fieldset className="complaint-evidence workspace-stack" key={item.id} disabled={working}>
        <legend>{index+1}. {origins[item.origin]}</legend>
        <label className="field">{tr('Review and edit the excerpt','अंश की समीक्षा और संपादन करें')}<textarea rows={4} maxLength={maxEvidenceText} value={item.text} onChange={(event) => update({ ...item,text:event.currentTarget.value,reviewed:false })} /></label>
        <div className="workspace-actions">
          <Button variant="secondary" onClick={() => update({ ...item,text:redactText(item.text),reviewed:false })}>{tr('Redact common sensitive patterns','सामान्य संवेदनशील जानकारी हटाएँ')}</Button>
          <Button variant="quiet" onClick={() => onChange(evidence.filter(({ id }) => id !== item.id))}>{tr('Remove excerpt','अंश हटाएँ')}</Button>
        </div>
        <label><input type="checkbox" checked={item.reviewed} disabled={!item.text.trim() || !privateText(item.text,maxEvidenceText)} onChange={(event) => update({ ...item,reviewed:event.currentTarget.checked })} /> {tr('I reviewed this excerpt and removed private details','मैंने अंश की समीक्षा की और निजी जानकारी हटा दी')}</label>
      </fieldset>
    })}
  </div>
}
