import { lazy, Suspense, useCallback, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import type { FarmProfile } from '../../api/profiles'
import { getWeatherForecast } from '../../api/weather'
import type { WeatherForecast } from '../../api/weather'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { LocationSelector } from '../weather/LocationSelector'
import type { SelectedLocation } from '../weather/LocationSelector'
import { useForecastExpired } from '../weather/useForecastExpired'
import { formatMetric, forecastTimes } from '../weather/weatherFormatting'

const CropWeatherTiming = lazy(() => import('./CropWeatherTiming'))

function WeatherEvidence({ forecast, refresh }: { forecast: WeatherForecast; refresh: () => void }) {
  const { t, locale } = useLocale('crop')
  const expired = useForecastExpired(forecast.cache.expires_at)
  const times = forecastTimes(forecast.timezone, locale)
  const [timing, setTiming] = useState(false)
  const { provider, retrieved_at, cache, current, daily } = forecast
  return <Card>
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">{t('weather_source')}{' '}
          <a href={provider.url} className="font-semibold text-action-ink underline">{provider.name}</a> ·{' '}
          {t('weather_retrieved')}{' '}<time dateTime={retrieved_at}>{times.instant(retrieved_at)}</time>
        </p>
        <Badge variant={expired ? 'warning' : 'info'}>{t(expired ? 'weather_expired' : 'weather_fresh')}</Badge>
      </div>
      <p className="text-sm text-muted">{t('weather_expiry')}{' '}<time dateTime={cache.expires_at}>{times.instant(cache.expires_at)}</time>
        {' · '}<a className="underline" href={provider.license_url}>{provider.license}</a></p>
      <p className="text-sm text-muted">{t('weather_context_only')}</p>
      {!expired && <>
        <div>
          <h3 className="font-bold">{t('weather_current')}</h3>
          <p className="text-sm text-muted"><time dateTime={current.time}>{times.instant(current.time)}</time></p>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
            <div><dt className="text-muted">{t('weather_temperature')}</dt><dd className="font-semibold">{formatMetric(current.temperature_c, '°C')}</dd></div>
            <div><dt className="text-muted">{t('weather_humidity')}</dt><dd className="font-semibold">{formatMetric(current.relative_humidity_percent, '%')}</dd></div>
          </dl>
        </div>
        <div>
          <h3 className="font-bold">{t('weather_short_forecast')}</h3>
          <ul className="mt-2 grid gap-2 sm:grid-cols-3">
            {daily.slice(0, 3).map((day) => <li key={day.date} className="rounded-control border border-line px-3 py-2 text-sm">
              <time dateTime={day.date} className="font-bold">{times.day(day.date)}</time>
              <dl><div><dt className="text-muted">{t('weather_low_high')}</dt>
                <dd>{formatMetric(day.temperature_min_c, '°C')} / {formatMetric(day.temperature_max_c, '°C')}</dd></div>
                <div><dt className="text-muted">{t('weather_daily_rain')}</dt><dd>{formatMetric(day.precipitation_total_mm, 'mm')}</dd></div>
              </dl>
            </li>)}
          </ul>
        </div>
      </>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={refresh}>{t('weather_refresh')}</Button>
        {!expired && !timing && <Button variant="outline" onClick={() => setTiming(true)}>{t('weather_check_timing')}</Button>}
      </div>
      {!expired && timing && <Suspense fallback={<Spinner label={t('weather_loading_timing')} />}>
        <CropWeatherTiming location={forecast.requested_coordinates} retrievedAt={retrieved_at} />
      </Suspense>}
    </div>
  </Card>
}

export function CropWeather({ farm }: { farm: FarmProfile | null }) {
  const { t } = useLocale('crop')
  const [enabled, setEnabled] = useState(false)
  const { t: weather } = useLocale('weather')
  const [selected, setSelected] = useState<{ location: SelectedLocation; farm?: FarmProfile } | null>(null)
  const location = selected && (!selected.farm || selected.farm === farm) ? selected.location : null

  function selectFarm() {
    if (!farm?.coordinates) return
    setSelected({ farm, location: {
      ...farm.coordinates, label: farm.locality ?? farm.farm_name,
      context: [farm.district, farm.state].filter(Boolean).join(', '),
    } })
  }
  const { latitude, longitude } = location ?? {}
  const { state, retry, refresh } = useApiRequest(useCallback((options: ReadOptions) =>
    enabled && latitude !== undefined && longitude !== undefined
      ? getWeatherForecast({ latitude, longitude }, options) : Promise.resolve(null), [enabled, latitude, longitude]))
  return <section aria-labelledby="crop-weather-title" className="grid gap-3">
    <div><h2 id="crop-weather-title" tabIndex={-1} className="text-xl font-bold">{t('weather_title')}</h2>
      <p className="mt-1 text-sm text-muted">{t('weather_help')}</p></div>
    {!enabled ? <Button className="w-fit" variant="secondary" onClick={() => setEnabled(true)}>{t('weather_action')}</Button> :
      <>
        <div className="flex flex-wrap gap-2">
          {!!farm?.coordinates && (!location || selected?.farm !== farm) &&
            <div className="grid gap-1">
              <Button className="w-fit" variant="secondary" aria-describedby="crop-weather-coordinate-note"
                onClick={selectFarm}>{t('weather_saved_location')}</Button>
              <p id="crop-weather-coordinate-note" className="text-sm text-muted">
                {weather('using_this_location_sends_its_coordinates_to_the')}
              </p>
            </div>}
          <Button variant="outline" onClick={() => { setEnabled(false); setSelected(null) }}>{t('weather_clear')}</Button>
        </div>
        <LocationSelector location={location} onSelect={(value) => setSelected({ location: value })} heading={t('weather_location')} />
        {location && (state.status === 'loading' ? <Spinner label={t('weather_loading')} /> :
          state.status === 'error' ? <ApiErrorState heading={t('weather_error')} error={state.error} onRetry={retry} retryLabel={t('advanced_retry')} /> :
          state.data && <WeatherEvidence key={state.data.retrieved_at + latitude + ':' + longitude} forecast={state.data} refresh={refresh} />)}
      </>}
  </section>
}
