import { Link, useLocation } from 'react-router'
import { routes } from './routes'
import { Icon } from '../shared/ui/icon'
import { Navigation } from '../shared/ui/navigation'
import type { NavigationItem } from '../shared/ui/navigation'
import { WorkspaceProvider } from '../features/workspace/workspace-context'
import { ConnectivityNotice, RouteContent } from './route-content'

const publicItems = [routes.home, { ...routes.reviews, label: 'Scanner' }, routes.workspace, { ...routes.intelligence, label: 'Intelligence' }, { ...routes.extension, label: 'Extension' }, routes.mission]
const workspaceItems = [
  { ...routes.workspace, label: 'Student dashboard', icon: 'grid' },
  { ...routes.reviews, icon: 'file' },
  { ...routes.history, icon: 'clock' },
  { ...routes.applications, icon: 'layers' },
  { ...routes.data, icon: 'shield' },
  { ...routes.reports, icon: 'layers' },
  { ...routes.complaints, icon: 'file' },
  { ...routes.privacy, icon: 'shield' },
  { ...routes.intelligence, label: 'Public intelligence', icon: 'layers' },
  { ...routes.extension, icon: 'diagonal' },
] satisfies readonly NavigationItem[]

function Brand() {
  return <Link className="brand" to={routes.home.path}><span className="brand__mark"><Icon name="shield" size={22} /></span><span>Intern<span className="brand__accent">Proof</span></span></Link>
}

function Header({ workspace = false }: { workspace?: boolean }) {
  const { pathname } = useLocation()
  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Brand />
        {workspace
          ? <Link className="site-header__return" to={routes.home.path}>Public overview <Icon name="diagonal" size={16} /></Link>
          : <Navigation key={pathname} label="Primary" items={publicItems} variant="public" />}
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container site-footer__inner">
        <p className="site-footer__brand">InternProof · Local-first student recruitment safety</p>
        <nav aria-label="Footer">
          <ul className="site-footer__links">
            <li><Link to={routes.privacy.path}>Privacy &amp; Limitations</Link></li>
            <li><Link to={routes.terms.path}>Terms &amp; Conditions</Link></li>
            <li><a href="https://www.linkedin.com/in/om-singh-jadon-b92679314/" target="_blank" rel="noopener noreferrer" aria-label="Om Singh Jadon on LinkedIn">LinkedIn</a></li>
            <li><a href="https://github.com/OM2412/InternProof" target="_blank" rel="noopener noreferrer">GitHub</a></li>
          </ul>
        </nav>
        <p className="site-footer__honesty">Runs locally by default. Findings describe supplied text and do not verify employers.</p>
      </div>
    </footer>
  )
}

export function PublicLayout() {
  return <div className="site"><a className="skip-link" href="#main-content">Skip to content</a><Header /><ConnectivityNotice /><main id="main-content" tabIndex={-1}><RouteContent /></main><Footer /></div>
}

export function WorkspaceLayout() {
  const { pathname } = useLocation()
  return (
    <div className="site site--workspace">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Header workspace />
      <ConnectivityNotice />
      <div className="container workspace-layout">
        <div className="workspace-local-status">
          <span className="workspace-local-status__badge">Local-first · No login required</span>
          <p>Scanning and tracking work without sign-up; sync and reporting are optional.</p>
        </div>
        <aside className="workspace-sidebar"><p className="workspace-sidebar__label">Workspace</p><Navigation key={pathname} label="Workspace" items={workspaceItems} variant="workspace" /></aside>
        <main id="main-content" tabIndex={-1} className="workspace-main"><WorkspaceProvider><RouteContent /></WorkspaceProvider></main>
      </div>
      <Footer />
    </div>
  )
}
