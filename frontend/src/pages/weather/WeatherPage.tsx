import { useLocale } from '../../i18n/useLocale'
import { useCallback, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import { getFarm } from '../../api/profiles'
import { getWeatherForecast } from '../../api/weather'
import type { WeatherForecast } from '../../api/weather'
import { useAuth } from '../../auth/useAuth'
import type { AuthUser } from '../../auth/useAuth'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Card } from '../../components/ui/Card'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import type { ModuleNavigationItem } from '../../navigation/modules'
import { BackToDashboard } from '../BackToDashboard'
import { ModulePageIntro } from '../ModulePageIntro'
import { LocationSelector } from './LocationSelector'
import type { SelectedLocation } from './LocationSelector'
import { SavedFarmLocation } from './SavedFarmLocation'
import type { WeatherFarmRequest } from './SavedFarmLocation'
import { describeWeather, forecastTimes, formatMetric, formatProbability, formatWindFrom, locationDisplay, weatherNumber } from './weatherFormatting'

import { WeatherAnalysis, WeatherSectionHeading } from './WeatherAnalysis'
import { WeatherAdvisories } from './WeatherAdvisories'
import { WeatherIntelligence } from './WeatherIntelligence'
import { useForecastExpired } from './useForecastExpired'
import './weather.css'

type Times = ReturnType<typeof forecastTimes>

function Reading({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-muted">{label}</dt><dd className="mt-0.5 font-semibold wrap-anywhere">{value}</dd></div>
}

function CurrentWeather({ current, location, times }: { current: WeatherForecast['current']; location: SelectedLocation; times: Times }) {
  const { t } = useLocale('weather')
  const condition = describeWeather(current.weather_code, current.is_day)
  const daylight = t(current.is_day === null ? 'daylight_unavailable' : current.is_day ? 'day' : 'night')
  return (
    <section aria-labelledby="current-weather-title" className="weather-current-grid grid gap-4">
      <Card surface="elevated" className="weather-current" data-daylight={current.is_day === false ? 'night' : 'day'}>
        <svg className="weather-current-art" viewBox="0 0 410 245" aria-hidden="true" focusable="false" fill="none">
          <g stroke="currentColor">
            <circle cx="291" cy="102" r="56" /><circle cx="291" cy="102" r="77" strokeDasharray="2 7" />
            <path d="M291 13v12m0 154v12m-89-89h12m154 0h12" />
            <path d="M0 211c86-67 177-77 246-34 51 31 96 34 164-1M0 226c85-61 171-67 234-29 53 31 119 35 176-8M41 245c76-49 145-51 211-21 36 17 106 18 158-6M138 245c58-20 105-9 134 0" />
          </g>
        </svg>
        <div className="relative flex min-h-48 flex-col justify-between gap-5">
          <div>
            <h2 id="current-weather-title" className="font-heading text-lg font-bold">{t('current_conditions')}</h2>
            <p className="mt-1 text-sm">{t('modeled_conditions')} <time dateTime={current.time}>{times.instant(current.time)}</time></p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="weather-condition-mark grid size-13 shrink-0 place-items-center rounded-panel sm:size-16">
              <Icon name={condition.icon} className="size-8 sm:size-10" />
            </span>
            <div className="min-w-0">
              <p className={'font-heading font-bold leading-none tracking-tight tabular-nums ' + (current.temperature_c === null ? 'text-xl' : 'text-4xl sm:text-5xl')}>
                {formatMetric(current.temperature_c, '°C')}
              </p>
              <p className="mt-1 text-sm font-semibold">{condition.label} · {daylight}</p>
            </div>
          </div>
          <p className="flex items-start gap-2 text-sm font-semibold wrap-anywhere"><Icon name="pin" className="size-4" />{locationDisplay(location)}</p>
        </div>
      </Card>
      <Card surface="glass" className="weather-current-readings" header={<h3 className="text-base font-bold">{t('current_weather_readings')}</h3>}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <Reading label={t('feels_like')} value={formatMetric(current.apparent_temperature_c, '°C')} />
          <Reading label={t('relative_humidity')} value={formatMetric(current.relative_humidity_percent, '%')} />
          <Reading label={t('preceding_precipitation', { minutes: weatherNumber(current.interval_seconds / 60) })} value={formatMetric(current.precipitation_mm, 'mm')} />
          <Reading label={t('sustained_wind')} value={formatMetric(current.wind_speed_kmh, 'km/h')} />
          <Reading label={t('wind_from')} value={formatWindFrom(current.wind_direction_degrees)} />
          <Reading label={t('wind_gusts')} value={formatMetric(current.wind_gusts_kmh, 'km/h')} />
        </dl>
      </Card>
    </section>
  )
}

function DailyForecast({ days, times }: { days: WeatherForecast['daily']; times: Times }) {
  const { t } = useLocale('weather')
  return (
    <section aria-labelledby="daily-weather-title">
      <Card header={<WeatherSectionHeading id="daily-weather-title" icon="calendar">{t('seven_day_forecast')}</WeatherSectionHeading>}>
        <ul className="weather-day-grid grid gap-2.5" aria-label={t('daily_forecast_entries')}>
          {days.map((day, index) => {
            const condition = describeWeather(day.weather_code)
            return (
              <li key={day.date} className="min-w-0 rounded-control border border-line bg-elevated p-3 text-xs wrap-anywhere"
                data-today={index === 0 || undefined}>
                <p className="font-semibold"><time dateTime={day.date}>{times.day(day.date)}</time></p>
                {index === 0 && <span className="text-xs font-semibold text-action-ink">{t('today')}</span>}
                <div className="mt-2 flex items-start gap-1.5">
                  <Icon name={condition.icon} className="size-5 text-action-ink" />
                  <p className="font-semibold">{condition.label}</p>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5">
                  <Reading label={t('low')} value={formatMetric(day.temperature_min_c, '°C')} />
                  <Reading label={t('high')} value={formatMetric(day.temperature_max_c, '°C')} />
                  <div className="min-w-0"><dt className="text-muted"><abbr title={t('precipitation')}>{t('precip')}</abbr></dt>
                    <dd className="mt-0.5 font-semibold">{formatMetric(day.precipitation_total_mm, 'mm')}</dd></div>
                  <Reading label={t('peak_chance')} value={formatProbability(day.precipitation_probability_max_percent)} />
                  <Reading label={t('max_wind')} value={formatMetric(day.wind_speed_max_kmh, 'km/h')} />
                  <Reading label={t('max_gusts')} value={formatMetric(day.wind_gusts_max_kmh, 'km/h')} />
                  <div className="col-span-2"><Reading label={t('wind_from')} value={formatWindFrom(day.wind_direction_dominant_degrees)} /></div>
                  <Reading label={t('sunrise')} value={day.sunrise === null ? t('unavailable') : times.hour(day.sunrise)} />
                  <Reading label={t('sunset')} value={day.sunset === null ? t('unavailable') : times.hour(day.sunset)} />
                </dl>
              </li>
            )
          })}
        </ul>
      </Card>
    </section>
  )
}

function ForecastSource({ data, times }: { data: WeatherForecast; times: Times }) {
  const { t } = useLocale('weather')
  const { provider, cache, grid_coordinates: grid, requested_coordinates: requested } = data
  return (
    <section aria-labelledby="weather-source-title">
      <Card header={<WeatherSectionHeading id="weather-source-title" icon="info">{t('source_and_freshness')}</WeatherSectionHeading>}>
        <p className="text-sm text-muted">
          {t('forecast_by')} <a className="font-semibold text-action-ink underline" href={provider.url}>{provider.name}</a> ·{' '}
          <a className="underline" href={provider.license_url}>{provider.license}</a>. {t('normalized_provider_data')}
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <Reading label={t('forecast_timezone')} value={data.timezone} />
          <div><dt className="text-muted">{t('retrieved')}</dt><dd className="mt-0.5 font-semibold"><time dateTime={data.retrieved_at}>{times.instant(data.retrieved_at)}</time></dd></div>
          <Reading label={t('response_freshness')} value={cache.hit ? t('cached_age', { seconds: weatherNumber(cache.age_seconds) }) : t('provider_retrieval')} />
          <div><dt className="text-muted">{t('cache_expires')}</dt><dd className="mt-0.5 font-semibold"><time dateTime={cache.expires_at}>{times.instant(cache.expires_at)}</time></dd></div>
          <Reading label={t('model_updated')} value={data.model_updated_at ? times.instant(data.model_updated_at) : t('provider_unavailable')} />
        </dl>
        <details className="mt-3 border-t border-line pt-1 text-sm">
          <summary className="w-fit cursor-pointer rounded-control py-2 font-semibold text-action-ink">{t('forecast_coordinates')}</summary>
          <dl className="grid gap-2 sm:grid-cols-2">
            <Reading label={t('requested_coordinates')} value={requested.latitude + '°, ' + requested.longitude + '°'} />
            <Reading label={t('forecast_grid_coordinates')} value={grid ? grid.latitude + '°, ' + grid.longitude + '°' : t('unavailable')} />
          </dl>
        </details>
      </Card>
    </section>
  )
}

function SelectedForecast({ location, farmCrops }: { location: SelectedLocation; farmCrops?: string[] }) {
  const { t, locale } = useLocale('weather')
  const { latitude, longitude } = location
  const load = useCallback((options: ReadOptions) => getWeatherForecast({ latitude, longitude }, options), [latitude, longitude])
  const { state, retry, refresh } = useApiRequest(load)
  const forecast = state.status === 'success' ? state.data : undefined
  const forecastRetrievedAt = forecast?.retrieved_at
  const times = forecast ? forecastTimes(forecast.timezone, locale) : undefined
  const expired = useForecastExpired(forecast?.cache.expires_at)
  return <>
    {state.status === 'loading' && <Card><Spinner label={t('forecast_loading_location', { place: locationDisplay(location) })} /></Card>}
    {state.status === 'error' && <Card><ApiErrorState heading={t('weather_forecast_unavailable')} error={state.error} onRetry={retry} retryLabel={t('retry_forecast')} /></Card>}
    {expired && <Alert variant="warning" heading={t('forecast_expired')} announcement="polite">
      <p>{t('forecast_expired_help')}</p>
      <Button className="mt-2" size="sm" variant="outline" onClick={refresh}>{t('refresh_forecast')}</Button>
    </Alert>}
    {forecast && times && <CurrentWeather current={forecast.current} location={location} times={times} />}
    <WeatherIntelligence latitude={latitude} longitude={longitude} forecastRetrievedAt={forecastRetrievedAt} farmCrops={farmCrops} />
    <WeatherAdvisories latitude={latitude} longitude={longitude} forecastRetrievedAt={forecastRetrievedAt} />
    {forecast && times && <>
      <WeatherAnalysis data={forecast} times={times} dailyForecast={<DailyForecast days={forecast.daily} times={times} />} />
      <ForecastSource data={forecast} times={times} />
    </>}
  </>
}

type PublicWeatherLocation = {
  publicLocation: SelectedLocation | null
  onSelectPublic: (location: SelectedLocation) => void
}

function WeatherLocations({ farm, publicLocation, onSelectPublic }: PublicWeatherLocation & { farm?: WeatherFarmRequest }) {
  const { t } = useLocale('weather')
  const [saved, setSaved] = useState<{ location: SelectedLocation; selection: number } | null>(null)
  const location = saved?.location ?? publicLocation
  return <div className="grid gap-5">
    {farm && <SavedFarmLocation request={farm} onSelect={(next) => setSaved((previous) => ({ location: next, selection: (previous?.selection ?? 0) + 1 }))} />}
    <LocationSelector key={saved?.selection ?? 0} location={location}
      onSelect={(next) => { setSaved(null); onSelectPublic(next) }} />
    {location ? <SelectedForecast location={location} farmCrops={farm?.state.status === 'success' ? farm.state.data?.current_crops : undefined} /> : (
      <section aria-label={t('weather_forecast')}><EmptyState heading={t('select_a_location_to_see_the_forecast')}
        description={t('search_indian_places_use_your_device_location_or')} /></section>
    )}
  </div>
}

function SignedInWeatherLocations({ user, ...props }: PublicWeatherLocation & { user: AuthUser }) {
  const loadFarm = useCallback((options: ReadOptions) => getFarm(() => user.getIdToken(), options), [user])
  const farm = useApiRequest(loadFarm)
  return <WeatherLocations {...props} farm={farm} />
}

export function WeatherPage({ module }: { module: ModuleNavigationItem }) {
  const { t } = useLocale('weather')
  const auth = useAuth()
  const user = auth.status === 'ready' ? auth.user : null
  const [publicLocation, setPublicLocation] = useState<SelectedLocation | null>(null)
  return (
    <div className="weather-dashboard min-w-0">
      <BackToDashboard />
      <ModulePageIntro module={module} description={t('local_forecasts_field_conditions_and_weather_trends_for')}
        summary={t('forecasts_and_weather_based_farming_advisories_are_available')} />
      {user
        ? <SignedInWeatherLocations key={user.uid} user={user} publicLocation={publicLocation} onSelectPublic={setPublicLocation} />
        : <WeatherLocations publicLocation={publicLocation} onSelectPublic={setPublicLocation} />}
    </div>
  )
}
