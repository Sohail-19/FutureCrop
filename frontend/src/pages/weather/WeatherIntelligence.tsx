import type { ApiError } from '../../api/errors'
import { translated } from '../../i18n/translated'
import { useLocale } from '../../i18n/useLocale'
import { useCallback, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { advisoryCategories } from '../../api/advisories'
import type { ReadOptions } from '../../api/client'
import { getWeatherIntelligence } from '../../api/weatherIntelligence'
import type { CropOption, IntelligenceQuery, WeatherExplanation, WeatherIntelligence as IntelligenceData } from '../../api/weatherIntelligence'
import type { Coordinates } from '../../api/weather'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useForecastExpired } from './useForecastExpired'
import { AdvisoryCard } from './WeatherAdvisories'
import { advisoryActivities, forecastTimes, formatMetric, weatherNumber } from './weatherFormatting'

const initialQuery: IntelligenceQuery = { activity: 'harvesting' }
const activityOptions = advisoryCategories.map((value) => ({ value, label: advisoryActivities[value][0] }))
const aliases = new Map([['paddy', 'rice'], ['corn', 'maize'], ['sarson', 'mustard'], ['sugar cane', 'sugarcane']])
const hazardNames = {
  heavy_precipitation: 'heavy precipitation', strong_wind: 'strong wind', thunderstorms: 'thunderstorms',
  high_temperature: 'high temperature', low_temperature: 'low temperature',
} as const
const statuses = {
  stage_guidance: ['Stage guidance', 'info'], general_weather: ['General weather guidance', 'neutral'],
  insufficient_data: ['Insufficient data', 'neutral'], forecast_indicator: ['Forecast indicator', 'warning'],
  conditions_conducive: ['Weather cue for scouting', 'warning'], screen_not_met: ['Scouting screen not met', 'neutral'],
} as const

type Times = ReturnType<typeof forecastTimes>

function ExplainWeather({ item, status, times }: { item: WeatherExplanation; status: keyof typeof statuses; times: Times }) {
  const { t } = useLocale('weather')
  const [label, variant] = statuses[status]
  const { period } = item
  return <article className="min-w-0 rounded-panel border border-line bg-elevated p-3 sm:p-4">
    <div className="flex flex-wrap items-center gap-2">
      <h4 className="min-w-0 font-bold wrap-anywhere">{translated(item, 'title', item.title)}</h4><Badge variant={variant}>{t('status_' + status, { defaultValue: label })}</Badge>
    </div>
    {period && <p className="mt-1 text-sm text-muted">
      <time dateTime={period.start}>{times.instant(period.start)}</time> {t('to')} <time dateTime={period.end}>{times.instant(period.end)}</time>
    </p>}
    <p className="mt-2">{translated(item, 'recommendation', item.recommendation)}</p>
    {item.limitations.length > 0 && <ul className="mt-2 list-disc space-y-1 ps-4 text-xs text-muted">
      {item.limitations.map((limit, index) => <li key={limit}>{translated(item, 'limitations.' + index, limit)}</li>)}
    </ul>}
    <details className="mt-2 border-t border-line pt-1 text-sm">
      <summary className="min-h-11 w-fit cursor-pointer rounded-control py-3 font-semibold text-action-ink">{t('evidence_and_sources')}</summary>
      <div className="grid gap-2">
        <p>{translated(item, 'explanation', item.explanation)}</p>
        {item.evidence.length > 0 && <dl className="grid gap-1">
          {item.evidence.map((reading) => {
            const { label, value, unit } = reading
            return <div className="flex flex-wrap justify-between gap-x-3" key={label}>
            <dt className="text-muted">{translated(reading, 'label', label)}</dt>
            <dd className="font-semibold tabular-nums">{unit === 'WMO' ? weatherNumber(value) : unit === 'h' ? t('evidence_hours', { amount: weatherNumber(value) }) : formatMetric(value, unit, 'detailed')}</dd>
          </div>
          })}
        </dl>}
        {item.missing_inputs.length > 0 && <p className="text-muted">{t('missing_inputs')} {item.missing_inputs.map((input, index) => translated(item, 'missing_inputs.' + index, input)).join(', ')}</p>}
        <ul className="flex flex-wrap gap-x-3 gap-y-2">{item.sources.map((source) =>
          <li key={source.url}><a className="text-action-ink underline underline-offset-2" href={source.url}>{translated(source, 'title', source.title)}</a></li>)}</ul>
        <p className="text-xs text-muted">{item.rule_id} {t('rule_version')} {item.rule_version}</p>
      </div>
    </details>
  </article>
}

function Group({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return <Card><details>
    <summary id={id} className="min-h-11 cursor-pointer rounded-control py-2 font-heading text-lg font-bold wrap-anywhere">{title}</summary>
    <div className="mt-3 grid gap-3">{children}</div>
  </details></Card>
}

export function WeatherIntelligence({ latitude, longitude, forecastRetrievedAt, farmCrops, sharedCooldown }: Coordinates & {
  forecastRetrievedAt?: string; farmCrops?: readonly string[]; sharedCooldown?: ApiError
}) {
  const { t } = useLocale('weather')
  const [query, setQuery] = useState(initialQuery)
  const [catalog, setCatalog] = useState<CropOption[]>([])
  const heading = useId()
  const load = useCallback(async (options: ReadOptions) => {
    const data = await getWeatherIntelligence({ latitude, longitude }, query, options)
    if (!options.signal?.aborted) setCatalog(data.crop_catalog)
    return { data, alreadyExpired: Date.parse(data.cache.expires_at) <= Date.now() }
  }, [latitude, longitude, query])
  const { state, retry } = useApiRequest(load)
  const success = state.status === 'success' ? state.data : undefined
  const data = success?.data
  const timerExpired = useForecastExpired(data?.cache.expires_at)
  const expired = success?.alreadyExpired || timerExpired
  const current: IntelligenceData | undefined = expired ? undefined : data
  const times = forecastTimes(current?.timezone ?? 'UTC')
  const stages = catalog.find(({ id }) => id === query.crop)?.stages ?? []
  const savedNames = new Set(farmCrops?.map((crop) => {
    const name = crop.trim().toLowerCase()
    return aliases.get(name) ?? name
  }))
  const saved = catalog.filter(({ id }) => savedNames.has(id))
  const chooseCrop = (crop: string) => setQuery({ activity: query.activity, crop: crop || undefined })

  return <section aria-labelledby={heading} className="grid gap-3">
    <h2 id={heading} className="text-xl font-bold">{t('weather_planning_and_risks')}</h2>
    {state.status === 'loading' && <Card><Spinner label={t('checking_weather_planning_and_risks')} /></Card>}
    {state.status === 'error' && <Card><ApiErrorState heading={t('weather_intelligence_unavailable')} error={state.error} onRetry={retry} retryLabel={t('retry_weather_intelligence')} sharedCooldown={sharedCooldown} /></Card>}
    {expired && <Alert variant="warning" heading={t('weather_planning_forecast_expired')} announcement="polite">
      <Button variant="outline" size="sm" onClick={() => setQuery({ ...query })}>{t('refresh_weather_intelligence')}</Button>
    </Alert>}
    {current && <div className="grid gap-2">
      {forecastRetrievedAt && forecastRetrievedAt !== current.retrieved_at && <Alert heading={t('planning_and_risks_use_a_different_forecast_snapshot')}>
        {t('compare_retrieval_times_when_reading_the_forecast_and')}
      </Alert>}
      <p className="text-sm text-muted">
        {t('upcoming_hours', { hours: weatherNumber(current.forecast_hours) })} · <a className="underline" href={current.provider.url}>{current.provider.name}</a> ·{' '}
        <a className="underline" href={current.provider.license_url}>{current.provider.license}</a>. {t('normalized_provider_data')}{' '}
        {t('retrieved')} <time dateTime={current.retrieved_at}>{times.instant(current.retrieved_at)}</time>.
      </p>
    </div>}

    <Card header={<h3 id="weather-risks" tabIndex={-1} className="text-lg font-bold">{t('extreme_weather_risk_indicators')}</h3>}>
      <p className="text-sm text-muted">{t('futurecrop_forecast_screening_check_imd_for_official_warnings')}</p>
      {current && <div className="mt-3 grid gap-3">
        {current.hazards.length === 0 && <p role="status">{current.forecast_hours
          ? t('no_hazards')
          : t('no_hazard_hours')}</p>}
        {current.incomplete_hazards.length > 0 && <p className="text-sm text-muted">
          {t('incomplete_coverage')} {current.incomplete_hazards.map((hazard) => t('hazard_' + hazard, { defaultValue: hazardNames[hazard] })).join(', ')}
        </p>}
        {current.hazards.map((item) => <ExplainWeather key={item.hazard + item.period.start} item={item} status={item.status} times={times} />)}
      </div>}
    </Card>

    <Group title={t('farming_activity_planner')} id="weather-farm-work">
      <Select label={t('farming_activity')} options={activityOptions.map(({ value, label }) => ({ value, label: t('activity_' + value, { defaultValue: label }) }))} value={query.activity} onChange={(event) => {
        const activity = advisoryCategories.find((item) => item === event.target.value)
        if (activity) setQuery({ ...query, activity })
      }} />
      <p className="text-sm text-muted">{t('windows_with_fewer_weather_concerns_rank_first_ties')}</p>
      {current && <>
        {current.planner.incomplete_windows > 0 && <p className="text-sm text-muted">
          {t('planner_incomplete', { gaps: weatherNumber(current.planner.incomplete_windows), total: weatherNumber(current.planner.assessed_windows) })}
        </p>}
        {current.planner.windows.length > 0
          ? <ol aria-label={t('ranked_activity_windows')} className="grid gap-3 md:grid-cols-2">
            {current.planner.windows.map((window) => <AdvisoryCard key={window.period.start} advisory={window} times={times} window={window} />)}
          </ol>
          : <p role="status">{t('planner_no_window', { hours: weatherNumber(current.planner.duration_hours) })}</p>}
      </>}
    </Group>

    <Group title={t('crop_specific_weather_guidance')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label={t('crop')} value={query.crop ?? ''} disabled={!catalog.length} onChange={(event) => chooseCrop(event.target.value)}
          options={[{ value: '', label: t('general_weather_guidance') }, ...catalog.map((entry) => ({ value: entry.id, label: translated(entry, 'label', entry.label) })),
            { value: 'other', label: t('other_crop') }]} />
        <Select label={t('growth_stage')} value={query.stage ?? ''} disabled={!stages.length}
          onChange={(event) => setQuery({ ...query, stage: event.target.value || undefined })}
          options={[{ value: '', label: t('unlisted_stage') }, ...stages.map((entry) => ({ value: entry.id, label: translated(entry, 'label', entry.label) }))]} />
        {saved.length > 0 && <Select label={t('use_a_crop_from_my_farm')} value="" onChange={(event) => chooseCrop(event.target.value)}
          options={[{ value: '', label: t('choose_saved_crop'), disabled: true }, ...saved.map((entry) => ({ value: entry.id, label: translated(entry, 'label', entry.label) }))]} />}
      </div>
      {current && <ExplainWeather item={current.crop_guidance} status={current.crop_guidance.status} times={times} />}
    </Group>

    <Group title={t('weather_based_disease_indicators')}>
      <p className="text-sm text-muted">{t('forecast_conditions_can_guide_scouting_confirm_suspected_disease')}</p>
      {current && (current.disease_indicators.length
        ? current.disease_indicators.map((item) => <ExplainWeather key={item.disease} item={item} status={item.status} times={times} />)
        : <p className="text-sm text-muted">{t('choose_potato_to_check_the_supported_late_blight')}</p>)}
    </Group>


  </section>
}
