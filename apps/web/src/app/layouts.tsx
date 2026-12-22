import { Link, useLocation } from 'react-router'
import { overviewSections, routes } from './routes'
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

const footerGroups = [
  { label: 'Explore', sections: [overviewSections.watch, overviewSections.scan], pages: [routes.intelligence, routes.research, routes.workspace] },
  { label: 'Resources', sections: [overviewSections.method, overviewSections.faq], pages: [routes.extension, routes.complaints, routes.privacy] },
  { label: 'Project', sections: [overviewSections.founder], pages: [routes.mission, routes.design] },
]

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container site-footer__inner">
        <div className="site-footer__identity"><Brand /><p>Know what to check before you commit. A recruitment safety project for students and early-career applicants.</p></div>
        <nav aria-label="Footer" className="site-footer__groups">
          {footerGroups.map(({ label, sections, pages }) => (
            <div key={label} className="site-footer__group">
              <p>{label}</p>
              <ul>
                {sections.map((section) => <li key={section.id}><Link to={`${routes.home.path}#${section.id}`}>{section.label}</Link></li>)}
                {pages?.map((page) => <li key={page.path}><Link to={page.path}>{page.label}</Link></li>)}
              </ul>
            </div>
          ))}
        </nav>
        <div className="site-footer__end">
          <span className="site-footer__edition">InternProof / Public preview</span>
          <p>Independent project. No affiliation with government agencies.</p>
        </div>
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
        <aside className="workspace-sidebar"><p className="workspace-sidebar__label">Workspace</p><Navigation key={pathname} label="Workspace" items={workspaceItems} variant="workspace" /></aside>
        <main id="main-content" tabIndex={-1} className="workspace-main"><WorkspaceProvider><RouteContent /></WorkspaceProvider></main>
      </div>
    </div>
  )
}
