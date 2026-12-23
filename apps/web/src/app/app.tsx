import { lazy, useEffect, useRef } from 'react'
import { createRoutesFromElements, Route, useLocation, useRoutes } from 'react-router'
import { HomePage } from '../features/overview/home-page'
import { ExtensionPage } from '../features/overview/overview-stories'
import { ReviewPage } from '../features/workspace/scanner-page'
import { TermsPage } from '../features/complaints/terms-page'
import { ButtonLink } from '../shared/ui/controls'
import { PublicLayout, WorkspaceLayout } from './layouts'
import { routes } from './routes'

// Home, download instructions, and scanner stay with the offline shell. Other features load on demand.
const DesignSystemPage = lazy(() => import('../features/design-system/design-system-page').then(({ DesignSystemPage }) => ({ default: DesignSystemPage })))
const MissionPage = lazy(() => import('../features/nightwatch/mission-page').then(({ MissionPage }) => ({ default: MissionPage })))
const WorkspacePage = lazy(() => import('../features/workspace/workspace-pages').then(({ WorkspacePage }) => ({ default: WorkspacePage })))
const HistoryPage = lazy(() => import('../features/workspace/scan-history').then(({ HistoryPage }) => ({ default: HistoryPage })))
const ApplicationPage = lazy(() => import('../features/workspace/application-page').then(({ ApplicationPage }) => ({ default: ApplicationPage })))
const DataPage = lazy(() => import('../features/workspace/data-page').then(({ DataPage }) => ({ default: DataPage })))
const SyncPage = lazy(() => import('../features/workspace/sync-page').then(({ SyncPage }) => ({ default: SyncPage })))
const ReportsPage = lazy(() => import('../features/community/reports-page').then(({ ReportsPage }) => ({ default: ReportsPage })))
const IntelligencePage = lazy(() => import('../features/community/intelligence-page').then(({ IntelligencePage }) => ({ default: IntelligencePage })))
const ResearchPage = lazy(() => import('../features/community/research-page').then(({ ResearchPage }) => ({ default: ResearchPage })))
const ComplaintPage = lazy(() => import('../features/complaints/complaint-page').then(({ ComplaintPage }) => ({ default: ComplaintPage })))
const PrivacyPage = lazy(() => import('../features/complaints/privacy-page').then(({ PrivacyPage }) => ({ default: PrivacyPage })))

function NavigationEffects() {
  const { pathname, hash } = useLocation()
  const previous = useRef(pathname)

  useEffect(() => {
    const path = pathname.replace(/\/+$/, '') || '/'
    const route = Object.values(routes).find((item) => item.path === path.toLowerCase())
    document.title = `${route?.title ?? 'Page not found'} | InternProof`
    const changedPage = previous.current !== pathname
    previous.current = pathname
    const destination = hash ? document.getElementById(hash.slice(1)) : null
    if (destination) {
      destination.scrollIntoView({ block: 'start' })
      destination.focus({ preventScroll: true })
    } else if (changedPage) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      document.getElementById('main-content')?.focus({ preventScroll: true })
    }
  }, [pathname, hash])

  return null
}

function NotFoundPage() {
  return (
    <div className="container plain-page">
      <p className="eyebrow">404 / Not found</p>
      <h1>This page isn’t here.</h1>
      <p className="muted">The address doesn’t match an InternProof page.</p>
      <ButtonLink to={routes.home.path}>Back to overview</ButtonLink>
    </div>
  )
}

export const appRoutes = createRoutesFromElements(
  <>
    <Route element={<PublicLayout />}>
      <Route path={routes.home.path} element={<HomePage />} />
      <Route path={routes.terms.path} element={<TermsPage />} />
      <Route path={routes.extension.path} element={<ExtensionPage />} />
      <Route path={routes.mission.path} element={<MissionPage />} />
      <Route path={routes.missionControl.path} element={<MissionPage />} />
      <Route path={routes.intelligence.path} element={<IntelligencePage />} />
      <Route path={routes.research.path} element={<ResearchPage />} />
      <Route path={routes.design.path} element={<DesignSystemPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Route>
    <Route path={routes.workspace.path} element={<WorkspaceLayout />}>
      <Route index element={<WorkspacePage />} />
      <Route path={routes.reviews.path} element={<ReviewPage />} />
      <Route path={routes.history.path} element={<HistoryPage />} />
      <Route path={routes.applications.path} element={<ApplicationPage />} />
      <Route path={routes.data.path} element={<DataPage />} />
      <Route path={routes.complaints.path} element={<ComplaintPage />} />
      <Route path={routes.privacy.path} element={<PrivacyPage />} />
      <Route path={routes.sync.path} element={<SyncPage />} />
      <Route path={routes.reports.path} element={<ReportsPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Route>
  </>,
)

export function App() {
  const page = useRoutes(appRoutes)
  return <><NavigationEffects />{page}</>
}
