import { lazy, Suspense, useCallback, useState } from 'react'
import { getWeatherAdvisories } from '../../api/advisories'
import type { ReadOptions } from '../../api/client'
import { getWeatherForecast } from '../../api/weather'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { translated } from '../../i18n/translated'
import { useLocale } from '../../i18n/useLocale'
import type { SelectedLocation } from '../weather/LocationSelector'
import type { WeatherFarmRequest } from '../weather/SavedFarmLocation'
import { useForecastExpired } from '../weather/useForecastExpired'
import { describeWeather, forecastTimes, formatMetric, locationDisplay } from '../weather/weatherFormatting'
import { useResolvedWeatherLocation } from '../weather/weatherLocationSession'

const LocationSelector = lazy(() => import('../weather/LocationSelector').then(({ LocationSelector }) => ({ default: LocationSelector })))

function WeatherSummary({ location }: { location: SelectedLocation }) {
  const { t, locale } = useLocale('weather')
  const { t: common } = useLocale()
  const { latitude, longitude } = location
  const forecast = useApiRequest(useCallback((options: ReadOptions) =>
    getWeatherForecast({ latitude, longitude }, options), [latitude, longitude]))
  const outlook = useApiRequest(useCallback((options: ReadOptions) =>
    getWeatherAdvisories({ latitude, longitude }, options), [latitude, longitude]))
  const data = forecast.state.status === 'success' ? forecast.state.data : undefined
  const advisoryData = outlook.state.status === 'success' ? outlook.state.data : undefined
  const irrigation = advisoryData?.advisories.find(({ category }) => category === 'irrigation')
  const times = data && forecastTimes(data.timezone, locale)
  const advisoryTimes = advisoryData && forecastTimes(advisoryData.timezone, locale)
  const expired = useForecastExpired(data?.cache.expires_at)
  const advisoryExpiry = advisoryData && irrigation?.period
    ? Date.parse(irrigation.period.end) < Date.parse(advisoryData.cache.expires_at) ? irrigation.period.end : advisoryData.cache.expires_at
    : advisoryData?.cache.expires_at
  const advisoryExpired = useForecastExpired(advisoryExpiry)
  const condition = data && describeWeather(data.current.weather_code, data.current.is_day)
  return <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
    <section aria-label={t('weather_forecast')} className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-3">
      <p className="font-semibold wrap-anywhere">{locationDisplay(location)}</p>
      {forecast.state.status === 'loading' && <Spinner label={t('forecast_loading_location', { place: locationDisplay(location) })} />}
      {forecast.state.status === 'error' && <ApiErrorState heading={t('weather_forecast_unavailable')} error={forecast.state.error}
        onRetry={forecast.retry} retryLabel={t('retry_forecast')} />}
      {data && times && condition && <>
        <div className="flex flex-wrap items-center gap-2">
          <Icon name={condition.icon} className="size-6 text-action-ink" />
          <p className="font-heading text-xl font-bold tabular-nums">{formatMetric(data.current.temperature_c, '°C')}</p>
          <p className="text-muted">{condition.label}</p>
        </div>
        <p className="text-xs text-muted">{t('modeled_conditions')} <time dateTime={data.current.time}>{times.instant(data.current.time)}</time></p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label={common('dashboard_forecast_days')}>
          {data.daily.slice(0, 3).map((day) => <li key={day.date} className="grid gap-0.5">
            <time dateTime={day.date} className="font-semibold">{times.day(day.date)}</time>
            <span>{t('low')} {formatMetric(day.temperature_min_c, '°C')} · {t('high')} {formatMetric(day.temperature_max_c, '°C')}</span>
            <span className="text-xs text-muted">{t('precipitation')} {formatMetric(day.precipitation_total_mm, 'mm')}</span>
          </li>)}
        </ul>
        <p className="text-xs text-muted">
          <a className="font-semibold text-action-ink underline" href={data.provider.url}>{data.provider.name}</a>
          {' · '}{t('retrieved')} <time dateTime={data.retrieved_at}>{times.instant(data.retrieved_at)}</time>
          {' · '}{data.cache.hit ? t('cached_age', { seconds: data.cache.age_seconds }) : t('provider_retrieval')}
        </p>
        {expired && <div className="flex flex-wrap items-center gap-2">
          <Badge variant="warning">{t('forecast_expired')}</Badge>
          <Button size="sm" variant="outline" onClick={forecast.refresh}>{t('refresh_forecast')}</Button>
        </div>}
      </>}
    </section>
    <section aria-label={t('activity_irrigation')} className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-3">
      <h4 className="font-semibold">{t('activity_irrigation')}</h4>
      {outlook.state.status === 'loading' && <Spinner label={common('dashboard_loading_advisory')} />}
      {outlook.state.status === 'error' && <ApiErrorState heading={common('dashboard_advisory_unavailable')} error={outlook.state.error}
        onRetry={outlook.retry} retryLabel={common('dashboard_retry')} />}
      {advisoryExpired ? <div className="grid justify-items-start gap-2">
        <Badge variant="warning">{t('forecast_expired')}</Badge>
        <Button size="sm" variant="outline" onClick={outlook.refresh}>{common('dashboard_refresh_advisory')}</Button>
      </div> : irrigation && advisoryTimes && <>
        <div><Badge variant={irrigation.status === 'potentially_favorable' ? 'success' :
          irrigation.status === 'insufficient_data' ? 'neutral' : 'warning'}>{t('status_' + irrigation.status)}</Badge></div>
        <p>{translated(irrigation, 'recommendation', irrigation.recommendation)}</p>
        {irrigation.period && <p className="text-xs text-muted">
          <time dateTime={irrigation.period.start}>{advisoryTimes.instant(irrigation.period.start)}</time>{' '}{t('to')}{' '}
          <time dateTime={irrigation.period.end}>{advisoryTimes.instant(irrigation.period.end)}</time>
        </p>}
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-action-ink">{t('why_this_advice')}</summary>
          <p>{translated(irrigation, 'explanation', irrigation.explanation)}</p>
          <ul className="mt-2 list-disc space-y-1 ps-4 text-muted">
            {irrigation.limitations.map((item, index) => <li key={item}>{translated(irrigation, 'limitations.' + index, item)}</li>)}
          </ul>
          {irrigation.sources.map((source) => <a key={source.url} href={source.url}
            className="mt-1 block break-words text-action-ink underline">{translated(source, 'title', source.title)}</a>)}
        </details>
      </>}
    </section>
  </div>
}

export function DashboardWeather({ farm }: { farm: WeatherFarmRequest }) {
  const [choosing, setChoosing] = useState(false)
  const [editorReset, resetEditor] = useState(0)
  const { t } = useLocale()
  const { t: weather } = useLocale('weather')
  const { ready, saved, selectedFarm, location, select, selectFarm, clear } = useResolvedWeatherLocation(farm)
  if (!ready) return <Spinner label={weather('restoring_weather_location')} />
  return <div className="grid gap-3">
    {!location && <p className="text-muted">{t('dashboard_weather_prompt')}</p>}
    {farm.state.status === 'success' && farm.state.data && !saved && !location && <p className="text-xs text-muted">{weather('no_saved_coordinates')}</p>}
    {selectedFarm && farm.state.status === 'loading' && <Spinner label={weather('checking_your_farm_profile')} />}
    {selectedFarm && farm.state.status === 'error' && <ApiErrorState heading={weather('saved_farm_location_unavailable')}
      error={farm.state.error} onRetry={farm.retry} retryLabel={weather('retry_farm_profile')} />}
    {saved && !selectedFarm && <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={selectFarm}>{weather('use_saved_farm_location')}</Button>
      <p className="text-xs text-muted">{weather('using_this_location_sends_its_coordinates_to_the')}</p>
    </div>}
    <details onToggle={(event) => setChoosing(event.currentTarget.open)}>
      <summary className="min-h-11 w-fit cursor-pointer py-2 font-semibold text-action-ink">{t('dashboard_choose_location')}</summary>
      {choosing && <Suspense fallback={<Spinner label={t('dashboard_loading_location')} />}>
        <LocationSelector key={`${selectedFarm ? 'farm' : 'other'}-${editorReset}`} heading={t('dashboard_forecast_location')} location={location} onSelect={select} />
      </Suspense>}
    </details>
    {(location || selectedFarm) && <Button className="justify-self-start" size="sm" variant="ghost" onClick={() => { clear(); resetEditor((value) => value + 1) }}>
      {weather('clear_weather_location')}
    </Button>}
    {!location && !selectedFarm && <p className="text-xs text-muted">{weather('weather_location_tab_notice')}</p>}
    {location && <WeatherSummary key={location.latitude + ':' + location.longitude} location={location} />}
  </div>
}
