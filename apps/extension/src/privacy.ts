export const maximumTextLength = 24_000

const credentialWording = /\b(?:pass[\s-]?(?:word|code|phrase)s?|(?:one[\s-]?time|verification|security|authentication|login|sign[\s-]?in|recovery|backup|access)\s+(?:passwords?|codes?|tokens?|pins?)|otps?|(?:account|atm|upi)\s+pin|(?:secret|api|private)\s+keys?|session\s+(?:cookies?|tokens?))\b|पासवर्ड|पासकोड|ओटीपी|सत्यापन\s*कोड/iu
const codeOnly = /^\s*[\p{Nd}](?:[\s-]*[\p{Nd}]){3,7}\s*$/u
const secretToken = /\b(?:bearer\s+[\w./+\-=]{8,}|[\w-]{12,}\.[\w-]{12,}\.[\w-]{12,})\b/iu
const removed = '[Private content omitted]'

export function redactRecruitmentText(text: string): string {
  let checkContinuation = false
  // Preserve separators and Unicode in retained lines; analyzer offsets index this output.
  return text.split(/(\r\n|\r|\n)/u).map((line, index) => {
    if (index % 2 || !line.trim()) return line
    const credential = credentialWording.exec(line)
    const redact = credential || secretToken.test(line) || codeOnly.test(line) || checkContinuation
    checkContinuation = credential !== null && /^\s*(?:is\s*)?(?:[:：=–—-]\s*)?$/iu.test(line.slice(credential.index + credential[0].length))
    return redact ? removed : line
  }).join('')
}
