import { useSyncExternalStore } from 'react'

export const optionalApiWakeMessage = 'Waking up optional API server (free tier cold start can take ~30s). Local scanning and tracking continue working offline.'

export function optionalApiProblem(error: unknown, fallback: string): string {
  if (typeof error !== 'object' || error === null) return fallback
  if (('code' in error && error.code === 'offline') || ('status' in error && error.status === 0)) return optionalApiWakeMessage
  return fallback
}

function subscribe(notify: () => void) {
  window.addEventListener('online', notify)
  window.addEventListener('offline', notify)
  return () => {
    window.removeEventListener('online', notify)
    window.removeEventListener('offline', notify)
  }
}

// A browser-level hint only; it is not a health check for the optional APIs.
export function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true)
}
