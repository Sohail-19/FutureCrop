import { lazy, Suspense, useId, useRef, useState } from 'react'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'
import { translated } from '../../i18n/translated'
import { useLocale } from '../../i18n/useLocale'
import type { SelectedLocation } from '../weather/LocationSelector'
import type { WeatherFarmRequest } from '../weather/SavedFarmLocation'
import { useForecastExpired } from '../weather/useForecastExpired'
import { useSelectedWeatherRead } from '../weather/useSelectedWeatherRead'
import { advisoryStatusDisplay, describeWeather, forecastTimes, formatMetric, locationDisplay, weatherNumber } from '../weather/weatherFormatting'
import { useResolvedWeatherLocation, useSelectedWeatherReads } from '../weather/weatherLocationSession'

const LocationSelector = lazy(() => import('../weather/LocationSelector').then(({ LocationSelector }) => ({ default: LocationSelector })))

function WeatherSummary({ location }: { location: SelectedLocation }) {
  const { t, locale } = useLocale('weather')
  const { t: common } = useLocale()
  const reads = useSelectedWeatherReads()
  const forecast = useSelectedWeatherRead(location, reads.forecast.read, reads.forecast.clear)
  const outlook = useSelectedWeatherRead(location, reads.advisories.read, reads.advisories.clear)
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
  return <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
    <section aria-label={t('weather_forecast')} className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-3">
      {forecast.state.status === 'loading' && <Spinner label={t('forecast_loading_location', { place: locationDisplay(location) })} />}
      {forecast.state.status === 'error' && <ApiErrorState heading={t('weather_forecast_unavailable')} error={forecast.state.error}
        onRetry={forecast.retry} retryLabel={t('retry_forecast')} />}
      {data && times && condition && <>
        {expired && <div className="flex flex-wrap items-center gap-2 border-b border-line pb-2">
          <span role="status"><Badge variant="warning">{t('forecast_expired')}</Badge></span>
          <p className="basis-full text-xs text-muted">{t('last_conditions')}</p>
          <Button size="sm" variant="outline" className="min-h-11" onClick={forecast.refresh}>{t('refresh_forecast')}</Button>
        </div>}
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span className="domain-mark grid size-10 shrink-0 place-items-center rounded-control"><Icon name={condition.icon} className="size-6" /></span>
          <div className="min-w-0">
            <p className="font-heading text-2xl leading-tight font-bold tabular-nums wrap-anywhere">{formatMetric(data.current.temperature_c, '°C')}</p>
            <p className="text-muted wrap-anywhere">{condition.label}</p>
          </div>
        </div>
        <p className="text-xs text-muted">{t('modeled_conditions')} <time dateTime={data.current.time}>{times.instant(data.current.time)}</time></p>
        <p className="mt-1 text-sm font-semibold">{common('dashboard_forecast_days')}</p>
        <ul className="grid gap-1.5 sm:grid-cols-3" aria-label={common('dashboard_forecast_days')}>
          {data.daily.slice(0, 3).map((day) => <li key={day.date} className="min-w-0 rounded-control bg-elevated p-2 text-xs wrap-anywhere">
            <time dateTime={day.date} className="font-semibold">{times.day(day.date)}</time>
            <dl className="mt-1 grid grid-cols-2 gap-1 sm:grid-cols-1 xl:grid-cols-2">
              <div><dt className="text-muted">{t('low')}</dt><dd className="font-semibold tabular-nums">{formatMetric(day.temperature_min_c, '°C')}</dd></div>
              <div><dt className="text-muted">{t('high')}</dt><dd className="font-semibold tabular-nums">{formatMetric(day.temperature_max_c, '°C')}</dd></div>
              <div className="col-span-full"><dt className="text-muted">{t('precipitation')}</dt><dd className="font-semibold tabular-nums">{formatMetric(day.precipitation_total_mm, 'mm')}</dd></div>
            </dl>
          </li>)}
        </ul>
        <p className="text-xs text-muted">
          <a className="font-semibold text-action-ink underline" href={data.provider.url}>{data.provider.name}</a>
          {' · '}{t('retrieved')} <time dateTime={data.retrieved_at}>{times.instant(data.retrieved_at)}</time>
          {' · '}{data.cache.hit ? t('cached_age', { seconds: weatherNumber(data.cache.age_seconds) }) : t('provider_retrieval')}
        </p>
      </>}
    </section>
    <section aria-label={t('activity_irrigation')} className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-3">
      <h4 className="font-semibold">{t('activity_irrigation')}</h4>
      {outlook.state.status === 'loading' && <Spinner label={common('dashboard_loading_advisory')} />}
      {outlook.state.status === 'error' && <ApiErrorState heading={common('dashboard_advisory_unavailable')} error={outlook.state.error}
        onRetry={outlook.retry} retryLabel={common('dashboard_retry')} sharedCooldown={forecast.state.status === 'error' ? forecast.state.error : undefined} />}
      {advisoryExpired ? <div className="grid justify-items-start gap-2">
        <Badge variant="warning">{t('forecast_expired')}</Badge>
        <Button size="sm" variant="outline" className="min-h-11" onClick={outlook.refresh}>{common('dashboard_refresh_advisory')}</Button>
      </div> : irrigation && advisoryTimes && <>
        <div><Badge variant={advisoryStatusDisplay[irrigation.status][1]}>{t('status_' + irrigation.status)}</Badge></div>
        {irrigation.period && <p className="text-xs text-muted">
          <time dateTime={irrigation.period.start}>{advisoryTimes.instant(irrigation.period.start)}</time>{' '}{t('to')}{' '}
          <time dateTime={irrigation.period.end}>{advisoryTimes.instant(irrigation.period.end)}</time>
        </p>}
        <p className="font-medium">{translated(irrigation, 'recommendation', irrigation.recommendation)}</p>
        <ul className="list-disc space-y-1 ps-4 text-xs text-muted">
          {irrigation.limitations.map((item, index) => <li key={item}>{translated(irrigation, 'limitations.' + index, item)}</li>)}
        </ul>
        <details className="border-t border-line">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-action-ink">{t('why_this_advice')}</summary>
          <p>{translated(irrigation, 'explanation', irrigation.explanation)}</p>
          {irrigation.sources.map((source) => <a key={source.url} href={source.url}
            className="mt-1 block break-words text-action-ink underline">{translated(source, 'title', source.title)}</a>)}
        </details>
      </>}
    </section>
  </div>
}

export function DashboardWeather({ farm }: { farm: WeatherFarmRequest }) {
  const [choosing, setChoosing] = useState(false)
  const editorId = useId()
  const editorButton = useRef<HTMLButtonElement>(null)
  const { t } = useLocale()
  const { t: weather } = useLocale('weather')
  const { ready, saved, selectedFarm, location, select, selectFarm, clear } = useResolvedWeatherLocation(farm)
  if (!ready) return <Spinner label={weather('restoring_weather_location')} />

  function finishChoosing() {
    setChoosing(false)
    editorButton.current?.focus({ preventScroll: true })
  }

  return <div className="grid gap-3">
    {!location && <p className="text-muted">{t('dashboard_weather_prompt')}</p>}
    {farm.state.status === 'success' && farm.state.data && !saved && !location && <p className="text-xs text-muted">{weather('no_saved_coordinates')}</p>}
    {selectedFarm && farm.state.status === 'loading' && <Spinner label={weather('checking_your_farm_profile')} />}
    {selectedFarm && farm.state.status === 'error' && <ApiErrorState heading={weather('saved_farm_location_unavailable')}
      error={farm.state.error} onRetry={farm.retry} retryLabel={weather('retry_farm_profile')} />}
    {location && <div className="flex items-start gap-1.5">
      <Icon name="pin" className="mt-0.5 size-4 shrink-0 text-action-ink" />
      <div className="min-w-0 wrap-anywhere">
        <h4 className="text-base font-bold">{locationDisplay(location)}</h4>
        {location.context && location.labelKey !== 'manual_location' && <p className="text-xs text-muted">{location.context}</p>}
      </div>
    </div>}
    <div className="flex flex-wrap items-center gap-1.5">
      <Button ref={editorButton} size="sm" className="min-h-11" variant={location ? 'outline' : 'secondary'}
        aria-expanded={choosing} aria-controls={editorId} onClick={() => setChoosing(!choosing)}>
        {choosing ? weather('close_location_picker') : location ? weather('change_location') : t('dashboard_choose_location')}
      </Button>
      {saved && !selectedFarm && <Button size="sm" className="min-h-11" variant="outline" onClick={() => { selectFarm(); finishChoosing() }}>
        {weather('use_saved_farm_location')}
      </Button>}
      {(location || selectedFarm) && <Button size="sm" className="min-h-11" variant="ghost" onClick={() => { clear(); finishChoosing() }}>
        {weather('clear_weather_location')}
      </Button>}
    </div>
    {saved && !selectedFarm && <p className="text-xs text-muted">{weather('using_this_location_sends_its_coordinates_to_the')}</p>}
    {choosing || location?.attribution || location?.deviceName ? <div className="rounded-control border border-line bg-surface p-3">
      <Suspense fallback={<div id={editorId}><Spinner label={t('dashboard_loading_location')} /></div>}>
        <LocationSelector key={choosing ? 'open' : 'closed'} heading={t('dashboard_forecast_location')} location={location}
          embedded={{ editorId, open: choosing }}
          onSelect={(next) => { select(next); finishChoosing() }} />
      </Suspense>
    </div> : <div id={editorId} hidden />}
    {location && <WeatherSummary key={location.latitude + ':' + location.longitude} location={location} />}
    {!location && !selectedFarm && <p className="text-xs text-muted">{weather('weather_location_tab_notice')}</p>}
  </div>
}
