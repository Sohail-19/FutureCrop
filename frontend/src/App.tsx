import { useLocale } from './i18n/useLocale'
import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { AccountLanguage } from './i18n/AccountLanguage'
import { accountPath, farmProfilePath, profilePath } from './auth/navigation'
import { RequireAuth } from './auth/RequireAuth'
import { AppLayout } from './components/layout/AppLayout'
import { Spinner } from './components/ui/Spinner'
import { moduleNavigation } from './navigation/modules'
import { NotFoundPage } from './pages/NotFoundPage'
import { AssistantDraftProvider } from './pages/assistant/AssistantDraftProvider'
import { CropAssessmentProvider } from './pages/crop/CropAssessmentProvider'
import { WeatherLocationProvider } from './pages/weather/WeatherLocationProvider'

const Dashboard = lazy(() => import('./pages/DashboardPage').then(({ DashboardPage }) => ({ default: DashboardPage })))
const Weather = lazy(() => import('./pages/weather/WeatherPage').then(({ WeatherPage }) => ({ default: WeatherPage })))
const Crop = lazy(() => import('./pages/crop/CropPage').then(({ CropPage }) => ({ default: CropPage })))
const Market = lazy(() => import('./pages/market/MarketPage').then(({ MarketPage }) => ({ default: MarketPage })))
const Schemes = lazy(() => import('./pages/schemes/SchemesPage').then(({ SchemesPage }) => ({ default: SchemesPage })))
const Assistant = lazy(() => import('./pages/assistant/AssistantPage').then(({ AssistantPage }) => ({ default: AssistantPage })))
const AuthPage = lazy(() => import('./auth/AuthPage').then(({ AuthPage }) => ({ default: AuthPage })))
const Account = lazy(() => import('./auth/AccountPage').then(({ AccountPage }) => ({ default: AccountPage })))
const FarmerProfile = lazy(() => import('./pages/profiles/FarmerProfilePage').then(({ FarmerProfilePage }) => ({ default: FarmerProfilePage })))
const FarmProfile = lazy(() => import('./pages/profiles/FarmProfilePage').then(({ FarmProfilePage }) => ({ default: FarmProfilePage })))

const Showcase = __FUTURECROP_DEV_SERVER__
  ? lazy(() => import('./DesignSystemShowcase').then(({ DesignSystemShowcase }) => ({ default: DesignSystemShowcase })))
  : null

function DevelopmentShowcase() {
  const { t } = useLocale('common')
  useEffect(() => { document.title = 'Design system | FutureCrop' }, [])

  return Showcase && (
    <Suspense fallback={<main className="p-6"><Spinner label={t('loading_design_system')} /></main>}>
      <Showcase />
    </Suspense>
  )
}

export default function App() {
  const { t } = useLocale('common')
  return (
    <BrowserRouter>
      <AuthProvider>
        <WeatherLocationProvider>
          <AccountLanguage />
          <Routes>
            <Route element={<CropAssessmentProvider><AssistantDraftProvider><AppLayout /></AssistantDraftProvider></CropAssessmentProvider>}>
              <Route index element={<Suspense fallback={<Spinner label={t('dashboard_loading')} />}><Dashboard /></Suspense>} />
              {moduleNavigation.map((module) => (
                <Route key={module.id} path={module.path}
                  element={module.id === 'weather' ? (
                    <Suspense fallback={<Spinner label={t('loading_weather_dashboard')} />}><Weather module={module} /></Suspense>
                  ) : module.id === 'crop' ? (
                    <Suspense fallback={<Spinner label={t('loading_crop_dashboard')} />}><Crop module={module} /></Suspense>
                  ) : module.id === 'market' ? (
                    <Suspense fallback={<Spinner label={t('loading_market_dashboard')} />}><Market module={module} /></Suspense>
                  ) : module.id === 'schemes' ? (
                    <Suspense fallback={<Spinner label={t('loading_schemes_dashboard')} />}><Schemes module={module} /></Suspense>
                  ) : (
                    <Suspense fallback={<Spinner label={t('loading_module_status')} />}><Assistant module={module} /></Suspense>
                  )} />
              ))}
              <Route element={<RequireAuth />}>
                <Route path={accountPath} element={<Suspense fallback={<Spinner label={t('loading_account')} />}><Account /></Suspense>} />
                <Route path={profilePath} element={<Suspense fallback={<Spinner label={t('loading_profile')} />}><FarmerProfile /></Suspense>} />
                <Route path={farmProfilePath} element={<Suspense fallback={<Spinner label={t('loading_profile')} />}><FarmProfile /></Suspense>} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
            <Route path="/login" element={<Suspense fallback={<Spinner label={t('loading_sign_in')} />}><AuthPage action="login" /></Suspense>} />
            <Route path="/register" element={<Suspense fallback={<Spinner label={t('loading_registration')} />}><AuthPage action="register" /></Suspense>} />
            <Route path="/forgot-password" element={<Suspense fallback={<Spinner label={t('loading_password_reset')} />}><AuthPage action="reset" /></Suspense>} />
            {__FUTURECROP_DEV_SERVER__ && <Route path="/dev/design-system" element={<DevelopmentShowcase />} />}
          </Routes>
        </WeatherLocationProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
