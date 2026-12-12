import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { AppLayout } from './components/layout/AppLayout'
import { Spinner } from './components/ui/Spinner'
import { moduleNavigation } from './navigation/modules'
import { DashboardPage } from './pages/DashboardPage'
import { ModulePlaceholderPage } from './pages/ModulePlaceholderPage'
import { NotFoundPage } from './pages/NotFoundPage'

const Weather = lazy(() => import('./pages/weather/WeatherPage').then(({ WeatherPage }) => ({ default: WeatherPage })))

const Showcase = __FUTURECROP_DEV_SERVER__
  ? lazy(() => import('./DesignSystemShowcase').then(({ DesignSystemShowcase }) => ({ default: DesignSystemShowcase })))
  : null

function DevelopmentShowcase() {
  useEffect(() => { document.title = 'Design system | FutureCrop' }, [])

  return Showcase && (
    <Suspense fallback={<main className="p-6"><Spinner label="Loading design system…" /></main>}>
      <Showcase />
    </Suspense>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          {moduleNavigation.map((module) => (
            <Route key={module.id} path={module.path}
              element={module.id === 'weather' ? (
                <Suspense fallback={<Spinner label="Loading weather dashboard…" />}><Weather module={module} /></Suspense>
              ) : <ModulePlaceholderPage module={module} />} />
          ))}
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        {__FUTURECROP_DEV_SERVER__ && <Route path="/dev/design-system" element={<DevelopmentShowcase />} />}
      </Routes>
    </BrowserRouter>
  )
}
