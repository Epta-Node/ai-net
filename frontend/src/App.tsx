import React, { Suspense, lazy } from 'react'
import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom'
import { I18nextProvider } from 'react-i18next'
import i18n from './i18n'
import { WalletProvider } from './context/WalletContext'
import { ToastProvider } from './context/ToastContext'
import { NotificationProvider } from './context/NotificationContext'
import { RouteProgressProvider } from './context/RouteProgressContext'
import RouteProgressBar from './components/layout/RouteProgressBar'
import { ThemeProvider } from './context/ThemeContext'
import { AuthStatusListener } from './components/auth/AuthStatusListener'
import AppShell from './components/layout/AppShell'
import LandingPage from './pages/LandingPage'
import ErrorBoundary from './components/common/ErrorBoundary'
import PageErrorBoundary from './components/common/PageErrorBoundary'
import RouteLoader from './components/common/RouteLoader'
import { ProtectedRoute } from './components/auth/ProtectedRoute'
import { CommandPalette } from './components/common/CommandPalette'
import { MotionProvider } from './components/common/MotionProvider'
import { useCommandPalette } from './hooks/useCommandPalette'
import { useTextDirection } from './hooks/useTextDirection'
import './components/common/Toast.css'

// Route-level code splitting: every page except LandingPage (kept eager so
// the first paint on `/` is not delayed) is fetched on demand. Heavy
// route-only libraries (reactflow, recharts, jspdf, react-syntax-highlighter)
// therefore stay out of the initial bundle.
const DashboardPage = lazy(() => import('./pages/dashboard'))
const WalletPage = lazy(() => import('./pages/WalletPage'))
const AgentsPage = lazy(() => import('./pages/AgentsPage'))
const NewTaskPage = lazy(() => import('./pages/tasks/NewTaskPage'))
const TaskHistoryPage = lazy(() => import('./pages/tasks/TaskHistoryPage'))
const TaskHistoryTablePage = lazy(() => import('./pages/tasks/TaskHistoryTablePage'))
const AgentAnalyticsPage = lazy(() => import('./pages/AgentAnalyticsPage'))
const TaskDetailPage = lazy(() => import('./pages/TaskDetailPage'))
const RendererDemoPage = lazy(() => import('./pages/RendererDemoPage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))
const UnauthorizedPage = lazy(() => import('./pages/UnauthorizedPage'))
const ForbiddenPage = lazy(() => import('./pages/ForbiddenPage'))

// Lives INSIDE <Router> and the theme/wallet providers: useCommandPalette()
// calls useNavigate(), useTheme() and useWallet(), which all require their
// context providers to be mounted above this component.
const RoutedContent: React.FC = () => {
  // Keep <html lang/dir> in step with the active locale so future RTL locales
  // are viable (#732).
  useTextDirection()
  const { isOpen, closePalette, commands } = useCommandPalette()
  const { pathname } = useLocation()
  // Per-route document titles (#1144): each route announces itself for history,
  // navigation and screen readers; task detail titles include the task id, and
  // the previous title is restored whenever the route unmounts.
  const prevTitleRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    const previous = prevTitleRef.current ?? document.title
    prevTitleRef.current = previous
    let next = 'ai-net'
    if (pathname === '/') next = 'ai-net — Home'
    else if (pathname.startsWith('/dashboard')) next = 'ai-net — Dashboard'
    else if (pathname.startsWith('/wallet')) next = 'ai-net — Wallet'
    else if (pathname.startsWith('/agents/')) next = 'ai-net — Agent analytics'
    else if (pathname.startsWith('/agents')) next = 'ai-net — Agents'
    else if (pathname.startsWith('/tasks/new')) next = 'ai-net — New task'
    else if (pathname.startsWith('/tasks/history')) next = 'ai-net — Task history'
    else if (pathname.startsWith('/tasks/')) next = `ai-net — Task ${pathname.split('/')[2] ?? ''}`
    document.title = next
    return () => {
      document.title = previous
    }
  }, [pathname])

  return (
    <>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route
          path="/*"
          element={
            <AppShell>
              {/* Page-level boundary (#1019): a crashing route keeps the shell
                  and navigation; changing route clears the error. */}
              <PageErrorBoundary resetKey={pathname}>
              <Suspense fallback={<RouteLoader />}>
                <Routes>
                  <Route
                    path="/dashboard"
                    element={
                      <ProtectedRoute>
                        <DashboardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/wallet"
                    element={
                      <ProtectedRoute>
                        <WalletPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/agents"
                    element={
                      <ProtectedRoute>
                        <AgentsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/agents/:id/analytics"
                    element={
                      <ProtectedRoute>
                        <AgentAnalyticsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/tasks"
                    element={
                      <ProtectedRoute>
                        <TaskHistoryTablePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/tasks/new"
                    element={
                      <ProtectedRoute>
                        <NewTaskPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/tasks/history"
                    element={
                      <ProtectedRoute>
                        <TaskHistoryPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/tasks/:id"
                    element={
                      <ProtectedRoute>
                        <TaskDetailPage />
                      </ProtectedRoute>
                    }
                  />
                  {/* Auth failure states (#731). Public so a 401/403 can land
                      here even after the session is cleared. */}
                  <Route path="/unauthorized" element={<UnauthorizedPage />} />
                  <Route path="/forbidden" element={<ForbiddenPage />} />
                  {import.meta.env.DEV && (
                    <Route path="/renderer-demo" element={<RendererDemoPage />} />
                  )}
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
              </PageErrorBoundary>
            </AppShell>
          }
        />
      </Routes>

      <CommandPalette
        isOpen={isOpen}
        onClose={closePalette}
        commands={commands}
      />
    </>
  )
}

const App: React.FC = () => {
  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary>
        <MotionProvider>
          <ThemeProvider>
            <WalletProvider>
              <ToastProvider>
                <NotificationProvider>
                  <RouteProgressProvider>
                    <Router>
                      <RouteProgressBar />
                      <AuthStatusListener />
                      <RoutedContent />
                    </Router>
                  </RouteProgressProvider>
                </NotificationProvider>
              </ToastProvider>
            </WalletProvider>
          </ThemeProvider>
        </MotionProvider>
      </ErrorBoundary>
    </I18nextProvider>
  )
}

export default App
