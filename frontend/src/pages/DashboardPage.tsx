import { useLocale } from '../i18n/useLocale'
import { useRef } from 'react'
import { getModules } from '../api/modules'
import landscape from '../assets/illustrations/field-orbit.svg?no-inline'
import { Icon } from '../components/Icon'
import { ApiErrorState } from '../components/shared/ApiErrorState'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Skeleton } from '../components/ui/Skeleton'
import { useApiRequest } from '../hooks/useApiRequest'
import { moduleNavigation } from '../navigation/modules'
import { DashboardModuleCard } from './DashboardModuleCard'

export function DashboardPage() {
  const { t, locale } = useLocale('common')
  const { state, retry } = useApiRequest(getModules)
  const modulesHeading = useRef<HTMLHeadingElement>(null)
  const number = new Intl.NumberFormat(locale)
  const discovery = state.status === 'success' ? state.data : undefined
  const loading = state.status === 'loading'
  const modulesById = new Map(discovery?.modules.map((module) => [module.id, module]))

  function exploreModules() {
    modulesHeading.current?.focus({ preventScroll: true })
    modulesHeading.current?.scrollIntoView?.({ block: 'start' })
  }

  return (
    <div className="grid gap-6 md:gap-7">
      <section aria-labelledby="welcome-title" className="dashboard-hero grid overflow-hidden rounded-[1.5rem] border md:grid-cols-2">
        <div className="dashboard-hero-copy relative flex min-w-0 flex-col items-start justify-center px-5 py-7 md:px-7 md:py-6 xl:px-9 xl:py-7">
          <Badge variant="neutral">{t('platform_label')}</Badge>
          <h1 id="welcome-title" className="dashboard-hero-title mt-4 leading-[1.04] font-bold tracking-[-0.05em]">
            {t('intelligence_for')} <span className="dashboard-hero-emphasis">{t('smarter_farming_52')}</span>
          </h1>
          <p className="dashboard-hero-description mt-4 max-w-[39ch] text-sm leading-relaxed md:text-base">
            {t('explore_the_planned_tools_for_crop_decisions_agricultural')}
          </p>
          <Button onClick={exploreModules} className="dashboard-hero-action mt-5">
            {t('explore_modules')} <Icon name="down" className="size-4" />
          </Button>
        </div>
        <div className="dashboard-hero-art relative overflow-hidden">
          <img src={landscape} alt="" width={880} height={480} fetchPriority="high" />
        </div>
      </section>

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

      <section aria-labelledby="module-list-title">
        <h2 id="module-list-title" ref={modulesHeading} tabIndex={-1}
          className="mb-4 w-fit scroll-mt-40 rounded-sm text-[1.7rem] font-bold tracking-tight lg:scroll-mt-24">{t('dashboard_modules')}</h2>
        <ul className="module-bento grid gap-3 md:grid-cols-2 md:gap-4 lg:gap-5">
          {moduleNavigation.map((module) => (
            <DashboardModuleCard key={module.id} module={module} metadata={modulesById.get(module.id)} loading={loading} />
          ))}
        </ul>
      </section>
    </div>
  )
}
