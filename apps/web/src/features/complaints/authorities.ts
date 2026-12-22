import type { Authority } from './incident.ts'

export const authorities: Record<Authority, { url: string; name: [string,string]; guidance: [string,string]; phone?: '1930' | '1915' }> = {
  cybercrime: { url:'https://cybercrime.gov.in/',name:['National Cyber Crime Reporting Portal','राष्ट्रीय साइबर अपराध रिपोर्टिंग पोर्टल'],
    guidance:['For suspected cybercrime. For cyber financial fraud, call 1930 promptly; do not wait to finish this draft.','संदिग्ध साइबर अपराध के लिए। साइबर वित्तीय धोखाधड़ी में तुरंत 1930 पर कॉल करें; मसौदा पूरा होने का इंतज़ार न करें।'],phone:'1930' },
  suspect: { url:'https://cybercrime.gov.in/Webform/cyber_suspect.aspx',name:['I4C Report Suspect','I4C संदिग्ध की सूचना'],
    guidance:['For reporting suspect identifiers through I4C. This is not the same as filing a complaint.','I4C को संदिग्ध पहचान की सूचना देने के लिए। यह शिकायत दर्ज करने के समान नहीं है।'] },
  consumer: { url:'https://consumerhelpline.gov.in/',name:['National Consumer Helpline','राष्ट्रीय उपभोक्ता हेल्पलाइन'],
    guidance:['For applicable consumer grievances, call 1915. Check whether your case qualifies.','लागू उपभोक्ता शिकायतों के लिए 1915 पर कॉल करें। जाँचें कि आपका मामला लागू है या नहीं।'],phone:'1915' },
}

export const officialNavigation = { target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer' } as const

export function reviewedOfficialLink(authority: Authority, reviewed: boolean) {
  const href = authorities[authority].url
  return reviewed ? { href, ...officialNavigation } : null
}
