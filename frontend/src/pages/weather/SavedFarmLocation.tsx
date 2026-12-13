import { useLocale } from '../../i18n/useLocale'
import { useId } from 'react'
import { Link } from 'react-router'
import type { FarmProfile } from '../../api/profiles'
import { farmProfilePath } from '../../auth/navigation'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import type { useApiRequest } from '../../hooks/useApiRequest'
import type { SelectedLocation } from './LocationSelector'

export type WeatherFarmRequest = ReturnType<typeof useApiRequest<FarmProfile | null>>

export function SavedFarmLocation({ request, onSelect }: { request: WeatherFarmRequest; onSelect: (location: SelectedLocation) => void }) {
  const { t } = useLocale('weather')
  const headingId = useId()
  const { state, retry } = request
  const farm = state.status === 'success' ? state.data : null
  const location: SelectedLocation | null = farm?.coordinates ? {
    ...farm.coordinates,
    label: farm.locality ?? farm.farm_name,
    context: [...new Set([farm.district, farm.state].filter(Boolean))].join(', '),
  } : null

  return <section aria-labelledby={headingId}>
    <Card surface="glass">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="flex items-center gap-2 text-lg font-bold">
            <Icon name="pin" className="size-5 text-action-ink" />{t('saved_farm_location')}
          </h2>
          {location && <p className="mt-1 text-sm text-muted wrap-anywhere">{farm?.farm_name}{location.label !== farm?.farm_name && ' · ' + location.label}</p>}
        </div>
        {location && <Button size="sm" onClick={() => onSelect(location)}>{t('use_saved_farm_location')}</Button>}
      </div>
      {location && <p className="mt-2 text-sm text-muted">{t('using_this_location_sends_its_coordinates_to_the')}</p>}
      {state.status === 'loading' && <div className="mt-2"><Spinner label={t('checking_your_farm_profile')} /></div>}
      {state.status === 'error' && <div className="mt-3"><ApiErrorState heading={t('saved_farm_location_unavailable')}
        error={state.error} onRetry={retry} retryLabel={t('retry_farm_profile')} /></div>}
      {state.status === 'success' && !location && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <p className="text-muted">{t(farm ? 'no_saved_coordinates' : 'no_saved_farm')}</p>
          <Link className="inline-flex min-h-11 items-center rounded-control font-semibold text-action-ink underline" to={farmProfilePath}>{t('manage_farm_profile')}</Link>
        </div>
      )}
    </Card>
  </section>
}
