import { useCallback } from 'react'
import { getWeatherAdvisories } from '../../api/advisories'
import type { ReadOptions } from '../../api/client'
import type { Coordinates } from '../../api/weather'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { AdvisoryCard } from '../weather/WeatherAdvisories'
import { useForecastExpired } from '../weather/useForecastExpired'
import { forecastTimes } from '../weather/weatherFormatting'

export default function CropWeatherTiming({ location, retrievedAt }: { location: Coordinates; retrievedAt: string }) {
  const { t, locale } = useLocale('crop')
  const { t: weather } = useLocale('weather')
  const { latitude, longitude } = location
  const { state, retry, refresh } = useApiRequest(useCallback((options: ReadOptions) =>
    getWeatherAdvisories({ latitude, longitude }, options), [latitude, longitude]))
  const data = state.status === 'success' ? state.data : undefined
  const expired = useForecastExpired(data?.cache.expires_at)
  if (state.status === 'loading') return <Spinner label={t('weather_loading_timing')} />
  if (state.status === 'error') return <ApiErrorState heading={t('weather_timing_error')} error={state.error} onRetry={retry} retryLabel={t('advanced_retry')} />
  if (!data) return null
  if (expired) return <div className="grid gap-2"><p role="status">{t('weather_expired')}</p>
    <Button className="w-fit" variant="outline" onClick={refresh}>{t('weather_refresh')}</Button></div>
  const advice = data.advisories.find(({ category }) => category === 'fertilizer')
  const times = forecastTimes(data.timezone, locale)
  return <div className="grid gap-2">
    {data.retrieved_at !== retrievedAt && <p className="text-sm font-semibold">{weather('advisories_use_a_different_forecast_snapshot')}</p>}
    <p className="text-sm text-muted">{t('weather_timing_help')} ·{' '}
      <a href={data.provider.url} className="underline">{data.provider.name}</a> · {t('weather_retrieved')}{' '}
      <time dateTime={data.retrieved_at}>{times.instant(data.retrieved_at)}</time></p>
    {advice ? <ul><AdvisoryCard advisory={advice} times={times} /></ul> : <p>{t('weather_timing_unavailable')}</p>}
  </div>
}
