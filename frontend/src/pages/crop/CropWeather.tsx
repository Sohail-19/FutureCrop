import { lazy, Suspense, useState } from 'react'
import type { CropSite } from '../../api/crop'
import type { FarmProfile } from '../../api/profiles'
import type { WeatherForecast } from '../../api/weather'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import { findIndianState } from '../../i18n/indianStates'
import { useLocale } from '../../i18n/useLocale'
import { LocationSelector } from '../weather/LocationSelector'
import type { SelectedLocation } from '../weather/LocationSelector'
import { useForecastExpired } from '../weather/useForecastExpired'
import { createSelectedWeatherReads, useSelectedWeatherRead } from '../weather/useSelectedWeatherRead'
import { formatMetric, forecastTimes, savedFarmLocation } from '../weather/weatherFormatting'
import { useWeatherLocationSession } from '../weather/weatherLocationSession'

const CropWeatherTiming = lazy(() => import('./CropWeatherTiming'))
type WeatherReads = ReturnType<typeof createSelectedWeatherReads>

function WeatherEvidence({ forecast, refresh, read }: {
  forecast: WeatherForecast; refresh: () => void; read: WeatherReads['advisories']
}) {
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
            {daily.slice(0, 3).map((day) => <li key={day.date} className="min-w-0 rounded-control border border-line bg-elevated px-3 py-2 text-sm wrap-anywhere">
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
        <CropWeatherTiming location={forecast.requested_coordinates} retrievedAt={retrieved_at} read={read} />
      </Suspense>}
    </div>
  </Card>
}

function SameFieldContext({ location, site }: { location: SelectedLocation; site?: CropSite }) {
  const { t, language } = useLocale('crop')
  const fieldState = findIndianState(site?.location?.state)
  const forecastState = findIndianState(location.state)
  if (!fieldState || !forecastState) return <p className="text-sm text-muted">{t('weather_field_unknown')}</p>
  if (fieldState[0] === forecastState[0]) return <p className="text-sm text-muted">{t('weather_field_same_state')}</p>
  const label = language === 'hi' ? 2 : 1
  return <Alert heading={t('weather_field_mismatch')} variant="warning">{t('weather_field_mismatch_help', {
    forecast: forecastState[label], field: fieldState[label],
  })}</Alert>
}

function CropForecast({ location, reads }: { location: SelectedLocation; reads: WeatherReads }) {
  const { t } = useLocale('crop')
  const { state, retry, refresh } = useSelectedWeatherRead(location, reads.forecast.read, reads.forecast.clear)
  if (state.status === 'loading') return <Spinner label={t('weather_loading')} />
  if (state.status === 'error') return <ApiErrorState heading={t('weather_error')} error={state.error}
    onRetry={retry} retryLabel={t('advanced_retry')} />
  return <WeatherEvidence key={state.data.retrieved_at} forecast={state.data} refresh={refresh} read={reads.advisories} />
}

function sameCoordinates(first: SelectedLocation | null, second: SelectedLocation | null) {
  return first && second && first.latitude === second.latitude && first.longitude === second.longitude
}

export function CropWeather({ farm, site }: { farm: FarmProfile | null; site?: CropSite }) {
  const { t } = useLocale('crop')
  const [enabled, setEnabled] = useState(false)
  const { t: weather } = useLocale('weather')
  const [selected, setSelected] = useState<{ location: SelectedLocation; farm?: FarmProfile; reads: WeatherReads } | null>(null)
  const weatherSession = useWeatherLocationSession()
  const location = selected && (!selected.farm || selected.farm === farm) ? selected.location : null
  const saved = savedFarmLocation(farm)
  const shared = weatherSession.choice?.kind === 'farm' ? saved : weatherSession.location ?? null
  const reads = sameCoordinates(location, shared) && weatherSession.reads ? weatherSession.reads : selected?.reads

  function select(next: SelectedLocation, sourceFarm?: FarmProfile) {
    setSelected((previous) => ({
      location: next, farm: sourceFarm, reads: previous && previous.farm === sourceFarm && sameCoordinates(previous.location, next)
        ? previous.reads : createSelectedWeatherReads(),
    }))
  }

  function selectFarm() {
    if (farm && saved) select({ ...saved, state: farm.state }, farm)
  }

  function clear() {
    setEnabled(false)
    setSelected(null)
  }

  return <section aria-labelledby="crop-weather-title" className="grid gap-3">
    <div><h2 id="crop-weather-title" tabIndex={-1} className="text-xl font-bold">{t('weather_title')}</h2>
      <p className="mt-1 text-sm text-muted">{t('weather_help')}</p></div>
    {!enabled ? <Button className="w-fit" variant="secondary" onClick={() => setEnabled(true)}>{t('weather_action')}</Button> :
      <>
        <div className="flex flex-wrap items-start gap-2">
          {saved && (!location || selected?.farm !== farm) && <Button size="sm" variant="secondary" aria-describedby="crop-weather-coordinate-note"
            onClick={selectFarm}>{t('weather_saved_location')}</Button>}
          {shared && !sameCoordinates(saved, shared) && !sameCoordinates(location, shared) &&
            <Button size="sm" variant="outline" aria-describedby="crop-weather-coordinate-note"
              onClick={() => select(shared)}>{t('weather_use_shared_location')}</Button>}
          <Button size="sm" variant="ghost" onClick={clear}>{t('weather_clear')}</Button>
        </div>
        {(saved || shared) && <p id="crop-weather-coordinate-note" className="text-sm text-muted">
          {weather('using_this_location_sends_its_coordinates_to_the')}
        </p>}
        <LocationSelector location={location} onSelect={select} heading={t('weather_location')} />
        {location && reads ? <>
          <SameFieldContext location={location} site={site} />
          <CropForecast key={location.latitude + ':' + location.longitude} location={location} reads={reads} />
        </> : <p className="text-sm text-muted">{t('weather_choose_location')}</p>}
      </>}
  </section>
}
