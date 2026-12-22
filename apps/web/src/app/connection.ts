import { useSyncExternalStore } from 'react'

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
