import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Field } from '../../shared/ui/controls'
import { authorities, reviewedOfficialLink } from './authorities'
import { reference } from './incident'
import type { Authority, Language, Reference } from './incident'

export function OfficialHandoff({ language, reviewed, value, onChange }: { language: Language; reviewed: boolean; value: Reference | null; onChange: (value: Reference | null) => void }) {
  const [authority, setAuthority] = useState<Authority>(value?.authority ?? 'cybercrime')
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const tr = (en: string, hi: string) => language === 'hi' ? hi : en
  const i = language === 'hi' ? 1 : 0
  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!reviewed || !confirmed) return
    const form = new FormData(event.currentTarget)
    const next = reference(authority,String(form.get('reference') ?? ''),String(form.get('date') ?? ''))
    if (!next) { setError(tr('Enter the reference exactly as provided, without spaces or private identity details, and select its date.','प्राप्त संदर्भ बिना खाली स्थान या निजी पहचान विवरण के लिखें और तारीख चुनें।')); return }
    onChange(next); setConfirmed(false); setError(''); event.currentTarget.reset()
  }
  return <section className="workspace-stack">
    <h3>{tr('Choose and use the official channel yourself','उपयुक्त आधिकारिक माध्यम स्वयं चुनें')}</h3>
    <p>{tr('InternProof is not a government partner. Opening a portal sends no draft, does not file anything, and does not confirm a submission. Sign in or complete any checks only on the official site.', 'InternProof सरकारी भागीदार नहीं है। पोर्टल खोलने से मसौदा नहीं जाता, शिकायत दर्ज नहीं होती और कोई पुष्टि नहीं मिलती। साइन इन या अन्य जाँच केवल आधिकारिक साइट पर करें।')}</p>
    {(Object.keys(authorities) as Authority[]).map((id) => {
      const item = authorities[id]
      const link = reviewedOfficialLink(id,reviewed)
      return <div className="complaint-authority workspace-stack" key={id}>
        <h4>{item.name[i]}</h4><p>{item.guidance[i]} {item.phone && <a href={`tel:${item.phone}`}>{item.phone}</a>}</p>
        {link ? <a {...link}>{tr('Open official site (new tab)','आधिकारिक साइट खोलें (नया टैब)')}</a> : <p className="muted">{tr('Review the draft before opening the link.','लिंक खोलने से पहले मसौदा जाँचें।')}</p>}
      </div>
    })}
    <h3>{tr('Record an acknowledgement you received','प्राप्त पावती संदर्भ दर्ज करें')}</h3>
    <p>{tr('This is a manual note, not a verified submission status. Do not enter a payment, card, account, or identity number.', 'यह आपकी लिखी हुई जानकारी है, सत्यापित स्थिति नहीं। भुगतान, कार्ड, खाते या पहचान का नंबर न लिखें।')}</p>
    {value && <div className="workspace-stack"><p>{tr('User-entered, unverified','स्वयं दर्ज, असत्यापित')}: {value.value} · {authorities[value.authority].name[i]} · {value.date}</p>
      <Button variant="secondary" onClick={() => onChange(null)}>{tr('Remove recorded reference','दर्ज संदर्भ हटाएँ')}</Button></div>}
    {reviewed && <form className="workspace-stack" autoComplete="off" onSubmit={record}>
      <label className="field">{tr('Authority that issued the reference','संदर्भ जारी करने वाला प्राधिकरण')}<select value={authority} onChange={(event) => { setAuthority(event.currentTarget.value as Authority); setConfirmed(false) }}>
        {Object.entries(authorities).map(([id,item]) => <option key={id} value={id}>{item.name[i]}</option>)}
      </select></label>
      <Field name="reference" label={tr('Reference shown by the authority','प्राधिकरण द्वारा दिखाया गया संदर्भ')} required maxLength={60} autoComplete="off" onChange={() => setConfirmed(false)} />
      <Field name="date" type="date" label={tr('Date received','प्राप्ति की तारीख')} required onChange={() => setConfirmed(false)} />
      <label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.currentTarget.checked)} /> {tr('I received this reference from the authority myself','यह संदर्भ मुझे स्वयं प्राधिकरण से मिला है')}</label>
      <Button variant="secondary" type="submit" disabled={!confirmed}>{tr('Record manually entered reference','स्वयं दर्ज संदर्भ रखें')}</Button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>
}
