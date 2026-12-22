import type { MessageSender } from './browser.ts'
import { maximumTextLength } from './privacy.ts'

export type ScanMode = 'selection' | 'page'
export type PopupRequest =
  | { type: 'start'; mode: ScanMode }
  | { type: 'settings' }
  | { type: 'workspace'; origin: string }
  | { type: 'clear' }
export type ContentRequest = { type: 'analyze' | 'save'; text: string } | { type: 'open-workspace' } | { type: 'open-reports' }
export type StartScan = { type: 'show-scan'; mode: ScanMode }

const blockedHosts = new Set(['chromewebstore.google.com', 'microsoftedge.microsoft.com'])

export function supportedPage(value: unknown): boolean {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password &&
      !blockedHosts.has(url.hostname) && !(url.hostname === 'chrome.google.com' && /^\/webstore(?:\/|$)/u.test(url.pathname)) &&
      !/\.pdf$/iu.test(url.pathname)
  } catch { return false }
}

export function workspaceOrigin(value: string): string | null {
  try {
    const url = new URL(value)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (!(url.protocol === 'https:' || (local && url.protocol === 'http:')) || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') return null
    return url.origin
  } catch { return null }
}

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function mode(value: unknown): value is ScanMode { return value === 'selection' || value === 'page' }

export function parsePopupRequest(value: unknown): PopupRequest | null {
  const message = object(value)
  if (!message) return null
  if (message.type === 'start' && mode(message.mode)) return { type: 'start', mode: message.mode }
  if (message.type === 'settings' || message.type === 'clear') return { type: message.type }
  if (message.type === 'workspace' && typeof message.origin === 'string' && message.origin.length <= 2048) {
    const origin = workspaceOrigin(message.origin)
    if (origin) return { type: 'workspace', origin }
  }
  return null
}

export function parseContentRequest(value: unknown): ContentRequest | null {
  const message = object(value)
  if (!message) return null
  if (message.type === 'open-workspace' || message.type === 'open-reports') return { type: message.type }
  if ((message.type === 'analyze' || message.type === 'save') && typeof message.text === 'string' && message.text.trim() &&
    message.text.length <= maximumTextLength) return { type: message.type, text: message.text }
  return null
}

export function parseStartScan(value: unknown): StartScan | null {
  const message = object(value)
  return message?.type === 'show-scan' && mode(message.mode) ? { type: message.type, mode: message.mode } : null
}

export function senderRole(sender: MessageSender, extensionId: string, popupUrl: string): 'popup' | 'content' | null {
  if (sender.id !== extensionId) return null
  if (!sender.tab && sender.url === popupUrl) return 'popup'
  if (typeof sender.tab?.id === 'number' && sender.frameId === 0 && sender.documentId && supportedPage(sender.url)) return 'content'
  return null
}
