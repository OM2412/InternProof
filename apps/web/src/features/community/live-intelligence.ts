import { useEffect, useState } from 'react'
import { createReportClient, ReportRequestError } from '../../../../contracts/v1/report-client.ts'
import type { PublicSnapshot } from '../../../../contracts/v1/reports.ts'

import { apiOrigin } from '../../app/api-service'
import { useOnline } from '../../app/connection'

export type Feed = { state: 'loading' | 'live' | 'unavailable' | 'disconnected' | 'offline' | 'stale'; snapshot?: PublicSnapshot }

export function useIntelligence(from?: string, to?: string): Feed {
  const online = useOnline()
  const [feed, setFeed] = useState<Feed>({ state: 'loading' })
  useEffect(() => {
    const origin = apiOrigin
    if (!origin || !online) return
    const controller = new AbortController()
    const { signal } = controller
    let source: EventSource | undefined
    let retry: number | undefined
    let refreshRetry: number | undefined
    let cursor = -1
    let loading = false
    let again = false
    let open = false
    let reset = false
    setFeed({ state: 'loading' })

    function offline(state: 'unavailable' | 'disconnected') {
      if (!signal.aborted) setFeed((previous) => previous.snapshot ? { state: 'stale', snapshot: previous.snapshot } : { state })
    }

    async function connect(base: string) {
      try {
        const api = createReportClient(base)
        async function refresh() {
          if (signal.aborted) return
          if (loading) { again = true; return }
          window.clearTimeout(refreshRetry)
          loading = true
          try {
            const snapshot = await api.snapshot(from, to, signal)
            if (!signal.aborted) {
              setFeed((previous) => !reset && previous.snapshot && previous.snapshot.revision > snapshot.revision
                ? previous : { state: open ? 'live' : 'stale', snapshot })
              reset = false
            }
          } catch (error) {
            offline(error instanceof ReportRequestError && error.status === 503 ? 'unavailable' : 'disconnected')
            if (!signal.aborted) refreshRetry = window.setTimeout(() => void refresh(), 12_000)
          }
          finally { loading = false; if (again) { again = false; void refresh() } }
        }
        try { await api.snapshot(from, to, signal).then((snapshot) => { if (!signal.aborted) setFeed({ state: 'stale', snapshot }) }) }
        catch (error) {
          offline(error instanceof ReportRequestError && error.status === 503 ? 'unavailable' : 'disconnected')
          if (!signal.aborted) retry = window.setTimeout(() => void connect(base), 12_000)
          return
        }
        if (signal.aborted) return
        source = new EventSource(api.eventsUrl)
        source.onopen = () => { open = true; void refresh() }
        source.onerror = () => {
          open = false; offline('disconnected')
          if (source?.readyState === EventSource.CLOSED && !signal.aborted) retry = window.setTimeout(() => void connect(base), 12_000)
        }
        source.addEventListener('reset', (event: MessageEvent<string>) => {
          const next = Number(event.lastEventId)
          if (!Number.isSafeInteger(next) || next < 0) return
          cursor = next; reset = true; void refresh()
        })
        source.addEventListener('aggregate', (event: MessageEvent<string>) => {
          const next = Number(event.lastEventId)
          if (!Number.isSafeInteger(next) || next <= cursor) return
          cursor = next; void refresh()
        })
      } catch { offline('unavailable') }
    }
    void connect(origin)
    return () => { controller.abort(); source?.close(); window.clearTimeout(retry); window.clearTimeout(refreshRetry) }
  }, [online, from, to])
  if (!online) return feed.snapshot ? { state: 'stale', snapshot: feed.snapshot } : { state: 'offline' }
  return apiOrigin ? feed : { state: 'unavailable' }
}

export const feedLabels: Record<Feed['state'], string> = {
  loading: 'Connecting to reporting…', live: 'Live · reviewed public aggregates', unavailable: 'Reporting is unavailable',
  disconnected: 'Disconnected · no live data', offline: 'Offline · live reporting needs a connection', stale: 'Not live · showing the last available snapshot',
}
