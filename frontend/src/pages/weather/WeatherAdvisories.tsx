import { translated } from '../../i18n/translated'
import { useLocale } from '../../i18n/useLocale'
import { useCallback, useEffect, useState } from 'react'
import { getWeatherAdvisories } from '../../api/advisories'
import type { Advisory, AdvisoryMetric, WeatherAdvisories as AdvisoryData } from '../../api/advisories'
import type { ReadOptions } from '../../api/client'
import type { Coordinates } from '../../api/weather'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { advisoryActivities, formatMetric, forecastTimes, weatherNumber } from './weatherFormatting'

const statusDisplay = {
  potentially_favorable: ['Potentially favorable', 'success'],
  caution: ['Caution', 'warning'],
  unfavorable: ['Unfavorable', 'error'],
  insufficient_data: ['Insufficient data', 'neutral'],
} as const

const metricLabels: Record<AdvisoryMetric, string> = {
  rain_total: 'Forecast precipitation total', rain_peak: 'Peak hourly precipitation', rain_probability_peak: 'Highest hourly precipitation chance',
  air_temperature_min: 'Lowest air temperature', air_temperature_max: 'Highest air temperature',
  soil_temperature_min: 'Lowest surface soil temperature', soil_temperature_max: 'Highest surface soil temperature',
  soil_moisture_min: 'Lowest soil moisture (0–1 cm)', reference_et0_total: 'Reference ET₀ total',
  humidity_min: 'Lowest relative humidity', humidity_max: 'Highest relative humidity',
  wind_min: 'Lowest sustained wind', wind_max: 'Highest sustained wind', gust_max: 'Highest wind gust',
}
const comparisons = { gt: 'above', gte: 'at least', lte: 'at most' } as const

export function AdvisoryCard({ advisory, times, window }: {
  advisory: Advisory; times: ReturnType<typeof forecastTimes>; window?: { rank: number; duration_hours: number }
}) {
  const { t } = useLocale('weather')
  const [name, icon] = advisoryActivities[advisory.category]
  const [statusLabel, variant] = statusDisplay[advisory.status]
  const { period, evidence, missing_weather: missing, limitations, sources } = advisory
  return (
    <li className="min-w-0">
      <Card className="h-full" header={<div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-bold"><Icon name={icon} className="size-5 text-action-ink" />
          {window ? t('window_duration', { rank: weatherNumber(window.rank), hours: weatherNumber(window.duration_hours) }) : t('activity_' + advisory.category, { defaultValue: name })}
        </h3>
        <Badge variant={variant}>{t('status_' + advisory.status, { defaultValue: statusLabel })}</Badge>
      </div>}>
        <p className="font-medium">{translated(advisory, 'recommendation', advisory.recommendation)}</p>
        {period && <p className="mt-2 text-sm text-muted">
          <time dateTime={period.start}>{times.instant(period.start)}</time>
          {' '}{t('to')}{' '}<time dateTime={period.end}>{times.instant(period.end)}</time>
        </p>}
        <details className="mt-3 border-t border-line pt-1 text-sm">
          <summary className="min-h-11 w-fit cursor-pointer rounded-control py-3 font-semibold text-action-ink">{t('why_this_advice')}</summary>
          <div className="grid gap-3">
            <p>{translated(advisory, 'explanation', advisory.explanation)}</p>
            {evidence.length > 0 && <dl className="grid gap-1.5">
              {evidence.map(({ metric, value, unit, soil_estimate }) => <div key={metric} className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-muted">{t('metric_' + metric, { defaultValue: metricLabels[metric] })}{soil_estimate && ' (' + t('modeled_estimate') + ')'}</dt>
                <dd className="font-semibold tabular-nums">{formatMetric(value, unit, 'detailed')}</dd>
              </div>)}
            </dl>}
            {advisory.matched_screening_thresholds.length > 0 && <div>
              <p className="font-semibold">{t('futurecrop_screening_thresholds_met')}</p>
              <ul className="list-disc ps-4">
                {advisory.matched_screening_thresholds.map(({ metric, comparison, value }) => {
                  const reading = evidence.find((item) => item.metric === metric)
                  return reading && <li key={metric}>{t('metric_' + metric, { defaultValue: metricLabels[metric] })} · {t('comparison_' + comparison, { defaultValue: comparisons[comparison] })} {formatMetric(value, reading.unit, 'detailed')}</li>
                })}
              </ul>
            </div>}
            {missing.length > 0 && <p className="text-muted">{t('missing_forecast_evidence')} {missing.map((key) => t('metric_' + key, { defaultValue: metricLabels[key] })).join(', ')}</p>}
            <ul className="grid list-disc gap-1 ps-4 text-muted">
              {limitations.map((limit, index) => <li key={limit}>{translated(advisory, 'limitations.' + index, limit)}</li>)}
            </ul>
            <div>
              <p className="mb-1 font-semibold">{t('guidance_sources')}</p>
              <ul className="grid gap-1">
                {sources.map((source) => <li key={source.url}><a className="text-action-ink underline underline-offset-2" href={source.url}>{translated(source, 'title', source.title)}</a></li>)}
              </ul>
              <p className="mt-2 text-xs text-muted">{advisory.rule_id} {t('rule_version')} {advisory.rule_version}</p>
            </div>
          </div>
        </details>
      </Card>
    </li>
  )
}

function AdvisoryResults({ data, forecastRetrievedAt, refresh }: {
  data: AdvisoryData; forecastRetrievedAt?: string; refresh: () => void
}) {
  const { t } = useLocale('weather')
  const expiresAt = Date.parse(data.cache.expires_at)
  const [expired, setExpired] = useState(() => Date.now() >= expiresAt)
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [expiresAt])

  if (expired) return <Alert variant="warning" heading={t('advisory_forecast_expired')} announcement="polite">
    <p>{t('refresh_the_advisories_for_the_latest_forecast')}</p>
    <Button size="sm" variant="outline" className="mt-2" onClick={refresh}>{t('refresh_advisories')}</Button>
  </Alert>

  const times = forecastTimes(data.timezone)
  const differentSnapshot = forecastRetrievedAt !== undefined && forecastRetrievedAt !== data.retrieved_at
  return (
    <>
      {differentSnapshot && <Alert heading={t('advisories_use_a_different_forecast_snapshot')}>
        {t('the_advisory_evidence_and_dashboard_readings_were_retrieved')}
      </Alert>}
      <p className="text-sm text-muted">
        {t('forecast_by')} <a className="underline" href={data.provider.url}>{data.provider.name}</a> ·{' '}
        <a className="underline" href={data.provider.license_url}>{data.provider.license}</a>. {t('normalized_provider_data')}{' '}
        {t('retrieved')} <time dateTime={data.retrieved_at}>{times.instant(data.retrieved_at)}</time>.
        {data.cache.hit && ' ' + t('cached_age', { seconds: weatherNumber(data.cache.age_seconds) }) + '.'}
      </p>
      <ul aria-label={t('activity_advisories')} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data.advisories.map((item) => <AdvisoryCard key={item.category} advisory={item} times={times} />)}
      </ul>
    </>
  )
}

function AdvisoryRequest({ latitude, longitude, forecastRetrievedAt, refresh }: Coordinates & {
  forecastRetrievedAt?: string; refresh: () => void
}) {
  const { t } = useLocale('weather')
  const load = useCallback((options: ReadOptions) => getWeatherAdvisories({ latitude, longitude }, options), [latitude, longitude])
  const { state, retry } = useApiRequest(load)
  if (state.status === 'loading') return <Card><Spinner label={t('loading_farming_advisories')} /></Card>
  if (state.status === 'error') return <Card><ApiErrorState heading={t('farming_advisories_unavailable')} error={state.error} onRetry={retry} retryLabel={t('retry_advisories')} /></Card>
  return <AdvisoryResults key={state.data.evaluated_at} data={state.data} forecastRetrievedAt={forecastRetrievedAt} refresh={refresh} />
}

export function WeatherAdvisories({ latitude, longitude, forecastRetrievedAt }: Coordinates & { forecastRetrievedAt?: string }) {
  const { t } = useLocale('weather')
  const [refreshes, setRefreshes] = useState(0)
  return <section aria-labelledby="weather-advisories" className="grid gap-3">
    <div>
      <h2 id="weather-advisories" className="text-xl font-bold">{t('smart_farming_advisories')}</h2>
      <p className="mt-1 text-sm text-muted">{t('weather_screening_for_the_next_24_full_forecast')}</p>
    </div>
    <AdvisoryRequest key={refreshes} latitude={latitude} longitude={longitude} forecastRetrievedAt={forecastRetrievedAt}
      refresh={() => setRefreshes((previous) => previous + 1)} />
  </section>
}
