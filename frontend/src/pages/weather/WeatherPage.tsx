import { useCallback, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import { getWeatherForecast } from '../../api/weather'
import type { HourlyConditions, WeatherForecast } from '../../api/weather'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Card } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/EmptyState'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import type { ModuleNavigationItem } from '../../navigation/modules'
import { BackToDashboard } from '../BackToDashboard'
import { ModulePageIntro } from '../ModulePageIntro'
import { LocationSelector } from './LocationSelector'
import type { SelectedLocation } from './LocationSelector'
import { describeWeather, forecastTimes, formatDirection, formatMetric, formatProbability } from './weatherFormatting'

const headingStyle = 'text-xl font-bold'
const readingsStyle = 'grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3'

function Reading({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-muted">{label}</dt><dd className="mt-0.5 font-semibold wrap-anywhere">{value}</dd></div>
}

function HourRows({ hours, times }: { hours: HourlyConditions[]; times: ReturnType<typeof forecastTimes> }) {
  return <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Hourly forecast entries">
    {hours.map((hour) => (
      <li key={hour.time} className="min-w-0 rounded-control border border-line bg-elevated p-3 text-sm">
        <time dateTime={hour.time} className="block font-semibold">
          {times.hour(hour.time)} <span className="block text-xs font-normal text-muted">{times.hourlyDay(hour.time)}</span>
        </time>
        <p className="mt-2 font-semibold">{formatMetric(hour.temperature_c, '°C')}</p>
        <p className="text-muted">{describeWeather(hour.weather_code).label}</p>
        <p className="mt-1 text-xs text-muted">Precipitation chance {formatProbability(hour.precipitation_probability_percent)}</p>
      </li>
    ))}
  </ul>
}

function ForecastDetails({ data }: { data: WeatherForecast }) {
  const { current, provider, cache } = data
  const times = forecastTimes(data.timezone)
  const condition = describeWeather(current.weather_code, current.is_day)
  return (
    <div className="grid gap-5">
      <section aria-labelledby="current-weather-title">
        <Card header={<h2 id="current-weather-title" className={headingStyle}>Current conditions</h2>}>
          <div className="flex flex-wrap items-center gap-4">
            <div data-domain="weather" className="domain-mark grid size-14 shrink-0 place-items-center rounded-control">
              <Icon name={condition.icon} className="size-8" />
            </div>
            <div className="min-w-0">
              <p className="font-heading text-3xl font-bold wrap-anywhere">{formatMetric(current.temperature_c, '°C')}</p>
              <p className="font-semibold">{condition.label}</p>
              <p className="text-sm text-muted">Model conditions at <time dateTime={current.time}>{times.instant(current.time)}</time></p>
            </div>
          </div>
          <dl className={`${readingsStyle} mt-4 border-t border-line pt-4`}>
            <Reading label="Feels like" value={formatMetric(current.apparent_temperature_c, '°C')} />
            <Reading label="Humidity" value={formatMetric(current.relative_humidity_percent, '%')} />
            <Reading label={`Precipitation · preceding ${current.interval_seconds / 60} min`} value={formatMetric(current.precipitation_mm, 'mm')} />
            <Reading label="Wind speed" value={formatMetric(current.wind_speed_kmh, 'km/h')} />
            <Reading label="Wind direction" value={formatDirection(current.wind_direction_degrees)} />
            <Reading label="Wind gusts" value={formatMetric(current.wind_gusts_kmh, 'km/h')} />
          </dl>
        </Card>
      </section>
      <section aria-labelledby="hourly-weather-title">
        <Card header={<h2 id="hourly-weather-title" className={headingStyle}>48-hour forecast</h2>}>
          <HourRows hours={data.hourly.slice(0, 8)} times={times} />
          <details className="mt-3 border-t border-line pt-2">
            <summary className="cursor-pointer rounded-control py-2 text-sm font-semibold text-action-ink">Show remaining 40 hours</summary>
            <div className="mt-2"><HourRows hours={data.hourly.slice(8)} times={times} /></div>
          </details>
        </Card>
      </section>
      <section aria-labelledby="daily-weather-title">
        <Card header={<h2 id="daily-weather-title" className={headingStyle}>Seven-day forecast</h2>}>
          <ul className="grid gap-2 sm:grid-cols-2" aria-label="Daily forecast entries">
            {data.daily.map((day) => (
              <li key={day.date} className="rounded-control border border-line bg-elevated p-3 text-sm">
                <time dateTime={day.date} className="font-semibold">{times.day(day.date)}</time>
                <p className="mt-0.5 text-muted">{describeWeather(day.weather_code).label}</p>
                <dl className="mt-2 grid grid-cols-2 gap-2">
                  <Reading label="Low" value={formatMetric(day.temperature_min_c, '°C')} />
                  <Reading label="High" value={formatMetric(day.temperature_max_c, '°C')} />
                  <Reading label="Precipitation" value={formatMetric(day.precipitation_total_mm, 'mm')} />
                  <Reading label="Peak chance" value={formatProbability(day.precipitation_probability_max_percent)} />
                </dl>
              </li>
            ))}
          </ul>
        </Card>
      </section>
      <section aria-labelledby="weather-source-title">
        <Card header={<h2 id="weather-source-title" className={headingStyle}>Source and freshness</h2>}>
          <p className="text-sm text-muted">
            Forecast by <a className="font-semibold text-action-ink underline" href={provider.url}>{provider.name}</a> ·{' '}
            <a className="underline" href={provider.license_url}>{provider.license}</a>. {provider.changes}
          </p>
          <dl className={`${readingsStyle} mt-3`}>
            <Reading label="Forecast timezone" value={data.timezone} />
            <div><dt className="text-muted">Retrieved</dt><dd className="mt-0.5 font-semibold"><time dateTime={data.retrieved_at}>{times.instant(data.retrieved_at)}</time></dd></div>
            <Reading label="Response freshness" value={cache.hit ? `Cached · ${cache.age_seconds}s old at request` : 'Provider retrieval'} />
            <div><dt className="text-muted">Cache expires</dt><dd className="mt-0.5 font-semibold"><time dateTime={cache.expires_at}>{times.instant(cache.expires_at)}</time></dd></div>
            {data.model_updated_at && <div><dt className="text-muted">Model updated</dt><dd className="mt-0.5 font-semibold"><time dateTime={data.model_updated_at}>{times.instant(data.model_updated_at)}</time></dd></div>}
          </dl>
        </Card>
      </section>
    </div>
  )
}

function SelectedForecast({ location }: { location: SelectedLocation }) {
  const { latitude, longitude } = location
  const load = useCallback((options: ReadOptions) => getWeatherForecast({ latitude, longitude }, options), [latitude, longitude])
  const { state, retry } = useApiRequest(load)
  if (state.status === 'loading') return <Card><Spinner label={`Loading forecast for ${location.label}…`} /></Card>
  if (state.status === 'error') return <Card><ApiErrorState heading="Weather forecast unavailable" error={state.error} onRetry={retry} retryLabel="Retry forecast" /></Card>
  return <ForecastDetails data={state.data} />
}

export function WeatherPage({ module }: { module: ModuleNavigationItem }) {
  const [location, setLocation] = useState<SelectedLocation | null>(null)
  return (
    <div className="max-w-5xl">
      <BackToDashboard />
      <ModulePageIntro module={module} description="Check current conditions and local forecasts for a selected location."
        summary="Weather forecasts are available. The complete AgriWeather module is still in development." />
      <div className="grid gap-5">
        <LocationSelector location={location} onSelect={setLocation} />
        {location ? <SelectedForecast location={location} /> : (
          <section aria-label="Weather forecast"><EmptyState heading="Select a location to see the forecast"
            description="Search Indian places, use your device location, or enter coordinates." /></section>
        )}
      </div>
    </div>
  )
}
