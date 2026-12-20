import { useLocale } from '../i18n/useLocale'
import { useCallback, useRef } from 'react'
import type { ReadOptions } from '../api/client'
import { getModules } from '../api/modules'
import { getFarm } from '../api/profiles'
import type { ModuleDiscoveryResponse } from '../api/types'
import landscape from '../assets/illustrations/field-orbit.svg?no-inline'
import { useAuth } from '../auth/useAuth'
import type { AuthState, AuthUser } from '../auth/useAuth'
import { Icon } from '../components/Icon'
import { ApiErrorState } from '../components/shared/ApiErrorState'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useApiRequest } from '../hooks/useApiRequest'
import { findIndianState } from '../i18n/indianStates'
import { moduleNavigation } from '../navigation/modules'
import { DashboardModuleCard } from './DashboardModuleCard'
import { DashboardAssistant } from './dashboard/DashboardAssistant'
import { DashboardCrop } from './dashboard/DashboardCrop'
import { DashboardFarm } from './dashboard/DashboardFarm'
import { DashboardMarket } from './dashboard/DashboardMarket'
import { DashboardSchemes } from './dashboard/DashboardSchemes'
import { DashboardWeather } from './dashboard/DashboardWeather'
import { uniquePlaceParts } from './weather/weatherFormatting'

export function DashboardPage() {
  const auth = useAuth()
  const user = auth.status === 'ready' ? auth.user : null
  const { state, retry } = useApiRequest(getModules)
  return <DashboardWorkspace key={user ? 'farm-owner:' + user.uid : 'public'} user={user} authStatus={auth.status}
    registry={{ state, retry }} />
}

function DashboardWorkspace({ user, authStatus, registry: { state, retry } }: {
  user: AuthUser | null
  authStatus: AuthState['status']
  registry: Pick<ReturnType<typeof useApiRequest<ModuleDiscoveryResponse>>, 'state' | 'retry'>
}) {
  const { t, language } = useLocale()
  const modulesHeading = useRef<HTMLHeadingElement>(null)
  const discovery = state.status === 'success' ? state.data : undefined
  const loading = state.status === 'loading'
  const modulesById = new Map(discovery?.modules.map((module) => [module.id, module]))
  const farmRequest = useApiRequest(useCallback((options: ReadOptions) => user
    ? getFarm(() => user.getIdToken(), options) : Promise.resolve(null), [user]))
  const farm = farmRequest.state.status === 'success' ? farmRequest.state.data : null
  const waiting = authStatus === 'loading' || (!!user && farmRequest.state.status === 'loading')
  const region = findIndianState(farm?.state)
  const stateLabel = region?.[language === 'hi' ? 2 : 1]
  const farmParts = uniquePlaceParts(farm?.farm_name, farm?.locality, farm?.district)
  const distinctState = uniquePlaceParts(...farmParts, region?.[1] ?? farm?.state).length > farmParts.length
  const place = uniquePlaceParts(...farmParts, distinctState ? stateLabel ?? farm?.state : null).slice(1).join(', ')
  const content = {
    weather: <DashboardWeather farm={farmRequest} />,
    crop: <DashboardCrop farm={farm} />,
    market: <DashboardMarket state={region?.[1]} stateLabel={stateLabel} waiting={waiting} crops={farm?.current_crops ?? []} />,
    schemes: <DashboardSchemes user={user} waiting={waiting} state={region?.[0]} stateLabel={stateLabel} />,
    assistant: <DashboardAssistant signedIn={!!user} />,
  }

  function exploreModules() {
    modulesHeading.current?.focus({ preventScroll: true })
    modulesHeading.current?.scrollIntoView?.({ block: 'start' })
  }

  return (
    <div className="grid gap-4 md:gap-5">
      <section aria-labelledby="welcome-title" className="dashboard-hero grid overflow-hidden rounded-[1.5rem] border md:grid-cols-2">
        <div className="dashboard-hero-copy relative flex min-w-0 flex-col items-start justify-center gap-2 p-4 sm:gap-3 sm:p-5 md:px-6 xl:px-8">
          <h1 id="welcome-title" className="dashboard-hero-title leading-[1.06] font-bold tracking-[-0.05em]">
            {t('intelligence_for')} <span className="dashboard-hero-emphasis">{t('smarter_farming_52')}</span>
          </h1>
          <p className="dashboard-hero-description max-w-[43ch] text-sm leading-snug md:text-base md:leading-relaxed">
            {t('dashboard_intro')}
          </p>
          {farm && <p className="dashboard-hero-description flex min-w-0 items-start gap-1.5 text-sm">
            <Icon name="pin" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 wrap-anywhere"><strong>{farm.farm_name}</strong>{place && ' · ' + place}</span>
          </p>}
          <Button onClick={exploreModules} className="dashboard-hero-action">
            {t('explore_modules')} <Icon name="down" className="size-4" />
          </Button>
        </div>
        <div className="dashboard-hero-art relative overflow-hidden">
          <img src={landscape} alt="" width={880} height={480} fetchPriority="high" />
        </div>
      </section>

      {user && <DashboardFarm user={user} authStatus={authStatus} request={farmRequest} />}
      <section aria-labelledby="module-list-title">
        <h2 id="module-list-title" ref={modulesHeading} tabIndex={-1}
          className="mb-3 w-fit rounded-sm text-[1.65rem] font-bold tracking-tight">{t('dashboard_modules')}</h2>
        <ul aria-labelledby="module-list-title" className="module-bento">
          {moduleNavigation.map((module) => (
            <DashboardModuleCard key={module.id} module={module} metadata={modulesById.get(module.id)} loading={loading}>
              {content[module.id]}
            </DashboardModuleCard>
          ))}
        </ul>
      </section>

      {!user && <DashboardFarm user={user} authStatus={authStatus} request={farmRequest} />}

      <section aria-labelledby="platform-overview-title" className={state.status === 'error' ? '' : 'sr-only'}>
        <h2 id="platform-overview-title" className="sr-only">{t('platform_overview')}</h2>
        {state.status === 'error' && <Card>
          <ApiErrorState heading={t('live_module_metadata_unavailable')} error={state.error}
            onRetry={retry} retryLabel={t('retry_module_discovery')} />
        </Card>}
        {(loading || discovery) && <p role="status" className="sr-only">
          {loading ? t('loading_module_metadata') : t('module_metadata_ready')}
        </p>}
      </section>

    </div>
  )
}
