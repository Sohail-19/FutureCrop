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
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Skeleton } from '../components/ui/Skeleton'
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
  const { t, locale, language } = useLocale()
  const modulesHeading = useRef<HTMLHeadingElement>(null)
  const number = new Intl.NumberFormat(locale)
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
    <div className="grid gap-5 md:gap-7">
      <section aria-labelledby="welcome-title" className="dashboard-hero grid overflow-hidden rounded-[1.5rem] border md:grid-cols-2">
        <div className="dashboard-hero-copy relative flex min-w-0 flex-col items-start justify-center gap-2 p-4 sm:gap-3 sm:p-5 md:px-7 xl:px-9">
          <span className="hidden sm:block"><Badge variant="neutral">{t('platform_label')}</Badge></span>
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

      <section aria-labelledby="module-list-title">
        <h2 id="module-list-title" ref={modulesHeading} tabIndex={-1}
          className="mb-3 w-fit rounded-sm text-[1.65rem] font-bold tracking-tight">{t('dashboard_modules')}</h2>
        <ul aria-labelledby="module-list-title" className="module-bento grid items-start gap-3 md:grid-cols-2 md:gap-4 lg:gap-5">
          {moduleNavigation.map((module) => (
            <DashboardModuleCard key={module.id} module={module} metadata={modulesById.get(module.id)} loading={loading}>
              {content[module.id]}
            </DashboardModuleCard>
          ))}
        </ul>
      </section>

      <DashboardFarm user={user} authStatus={authStatus} request={farmRequest} />

      <section aria-labelledby="platform-overview-title">
        <h2 id="platform-overview-title" className="sr-only">{t('platform_overview')}</h2>
        {state.status === 'error' ? (
          <Card><ApiErrorState heading={t('live_module_metadata_unavailable')} error={state.error}
            onRetry={retry} retryLabel={t('retry_module_discovery')} /></Card>
        ) : (
          <div className="registry-glass-backdrop">
            <Card surface="glass" className="registry-glass">
              <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-5">
                <div className="flex items-center gap-3">
                  <span className="domain-mark grid size-10 shrink-0 place-items-center rounded-control"><Icon name="dashboard" /></span>
                  <div>
                    <p className="font-heading text-base font-bold">{t('module_registry')}</p>
                    <p className="text-sm text-muted">{t('scope_of_the_planned_platform')}</p>
                  </div>
                </div>
                <dl aria-label={t('module_registry_summary')} aria-busy={loading} className="registry-metrics grid grid-cols-2 divide-x divide-line border-t border-line pt-3 sm:border-t-0 sm:pt-0">
                  <div className="min-w-0 pe-3 sm:px-4">
                    <dt className="text-xs font-semibold text-muted">{t('registered_modules')}</dt>
                    <dd className="flex min-h-8 items-center font-heading text-2xl leading-8 font-bold text-action-ink tabular-nums">
                      {discovery ? number.format(discovery.modules.length) : <Skeleton className="h-4 w-5" />}
                    </dd>
                  </div>
                  <div className="min-w-0 ps-3 sm:px-4">
                    <dt className="text-xs font-semibold text-muted">{t('planned_features')}</dt>
                    <dd className="flex min-h-8 items-center font-heading text-2xl leading-8 font-bold text-action-ink tabular-nums">
                      {discovery ? number.format(discovery.total_planned_features) : <Skeleton className="h-4 w-7" />}
                    </dd>
                  </div>
                </dl>
              </div>
            </Card>
          </div>
        )}
        <p role="status" className="sr-only">
          {loading && t('loading_module_metadata')}
          {discovery && t('registry_counts', { modules: number.format(discovery.modules.length), features: number.format(discovery.total_planned_features) })}
        </p>
      </section>

    </div>
  )
}
