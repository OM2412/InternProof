import { Component, Suspense } from 'react'
import type { ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router'
import { Button, ButtonLink } from '../shared/ui/controls'
import { LoadingState } from '../shared/ui/feedback'
import { useOnline } from './connection'
import { routes } from './routes'

class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  render() {
    return this.state.failed ? <PageUnavailable /> : this.props.children
  }
}

function PageUnavailable() {
  const online = useOnline()
  return <div className="container plain-page" role="alert">
    <h1>{online ? 'This page couldn’t load.' : 'This page isn’t available offline.'}</h1>
    <p className="muted">{online ? 'Reload the page to try again, or return to the local scanner.' : 'Reconnect to load this page, or keep working in the local scanner.'}</p>
    <div className="workspace-actions"><Button onClick={() => location.reload()} disabled={!online}>Reload page</Button><ButtonLink to={routes.reviews.path} variant="secondary">Open local scanner</ButtonLink></div>
  </div>
}

export function RouteContent() {
  const { pathname } = useLocation()
  return <RouteBoundary key={pathname}><Suspense fallback={<div className="container plain-page"><LoadingState label="Loading page…" /></div>}><Outlet /></Suspense></RouteBoundary>
}

export function ConnectivityNotice() {
  const online = useOnline()
  return <div role="status">{!online && <div className="offline-notice"><div className="container">You’re offline. The <ButtonLink variant="quiet" to={routes.reviews.path}>local scanner</ButtonLink> still works. Live services and downloads need a connection.</div></div>}</div>
}
