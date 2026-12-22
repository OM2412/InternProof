import { useSyncExternalStore } from 'react'
import { Button } from '../shared/ui/controls'

interface BrowserInstallPrompt extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type OfflineStatus = 'unavailable' | 'preparing' | 'ready' | 'failed'
let snapshot: { offline: OfflineStatus; installable: boolean; installed: boolean } = { offline: 'unavailable', installable: false, installed: false }
let availablePrompt: BrowserInstallPrompt | undefined
const listeners = new Set<() => void>()

function update(changes: Partial<typeof snapshot>) {
  snapshot = { ...snapshot, ...changes }
  for (const notify of listeners) notify()
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

export function prepareOfflineApp() {
  if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return
  const workers = navigator.serviceWorker
  const workerURL = new URL('/sw.js', location.href).href
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  update({ installed: standalone, offline: 'preparing' })
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    availablePrompt = event as BrowserInstallPrompt
    update({ installable: true })
  })
  window.addEventListener('appinstalled', () => {
    availablePrompt = undefined
    update({ installable: false, installed: true })
  })

  function checkController() {
    if (workers.controller?.scriptURL === workerURL) update({ offline: 'ready' })
  }
  workers.addEventListener('controllerchange', checkController)
  checkController()
  void workers.register(workerURL, { updateViaCache: 'none' }).then((registration) => {
    function watchInstallation() {
      const worker = registration.installing
      if (!worker) return
      function checkInstallation() {
        if (worker?.state === 'redundant' && !registration.active && !registration.waiting) update({ offline: 'failed' })
      }
      worker.addEventListener('statechange', checkInstallation)
      checkInstallation()
    }
    registration.addEventListener('updatefound', watchInstallation)
    watchInstallation()
    checkController()
  }).catch(() => { if (snapshot.offline !== 'ready') update({ offline: 'failed' }) })
}

async function install() {
  const prompt = availablePrompt
  if (!prompt) return
  availablePrompt = undefined
  update({ installable: false })
  try {
    if ((await prompt.prompt()).outcome === 'accepted') update({ installed: true })
  } catch { /* The browser can still offer installation in its own menu. */ }
}

const setupCopy: Record<OfflineStatus, string> = {
  unavailable: 'Offline setup requires a supported browser and a secure production build.',
  preparing: 'Preparing the public shell and local scanner for offline use…',
  ready: 'Offline ready: you can reopen the overview and scanner without a connection on this browser.',
  failed: 'Offline setup couldn’t finish. Reload when connected to try again.',
}

export function OfflineSetup() {
  const { offline, installable, installed } = useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
  return <div className="editorial-offline">
    <p role="status">{setupCopy[offline]}</p>
    {!installed && (installable ? <Button variant="secondary" onClick={() => void install()}>Install InternProof</Button> : offline !== 'unavailable' && <p className="muted">If your browser offers Install or Add to Home Screen, you can use that menu to install InternProof.</p>)}
  </div>
}
