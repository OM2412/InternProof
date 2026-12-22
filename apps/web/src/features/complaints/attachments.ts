import { maxEvidenceText, redactText } from './incident.ts'

export const maxAttachmentBytes = 16 * 1024
export const attachmentAccept = '.txt,.log,text/plain'

/** Local import only. Never retain the original filename, MIME, bytes or an object URL to the original. */
export async function readTextAttachment(file: Pick<File, 'name' | 'size' | 'type' | 'arrayBuffer'>, enabled: boolean) {
  if (!enabled) throw new Error('Local private evidence storage is not enabled.')
  if (!/\.(txt|log)$/iu.test(file.name) || (file.type !== '' && file.type !== 'text/plain') || file.size <= 0 || file.size > maxAttachmentBytes) {
    throw new Error('Choose one UTF-8 .txt or .log file up to 16 KiB.')
  }
  const bytes = await file.arrayBuffer()
  if (bytes.byteLength !== file.size) throw new Error('File length changed.')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (!text.trim() || text.length > maxEvidenceText || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text) ||
    /<\s*(?:!doctype\b|\/?(?:html|script|svg|iframe|object|embed|body|head)\b)|^%PDF-|^PK\u0003\u0004/imu.test(text)) {
    throw new Error('Unsupported attachment content. Paste a short, redacted plain-text excerpt instead.')
  }
  return redactText(text)
}
