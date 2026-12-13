import { useCallback, useEffect, useId, useState } from 'react'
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
import { AdvisoryCard } from './WeatherAdvisories'
import { advisoryActivities, forecastTimes, formatMetric } from './weatherFormatting'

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
  const [label, variant] = statuses[status]
  const { period } = item
  return <article className="min-w-0 rounded-panel border border-line bg-elevated p-3 sm:p-4">
    <div className="flex flex-wrap items-center gap-2">
      <h4 className="font-bold">{item.title}</h4><Badge variant={variant}>{label}</Badge>
    </div>
    {period && <p className="mt-1 text-sm text-muted">
      <time dateTime={period.start}>{times.instant(period.start)}</time> to <time dateTime={period.end}>{times.instant(period.end)}</time>
    </p>}
    <p className="mt-2">{item.recommendation}</p>
    <details className="mt-2 border-t border-line pt-1 text-sm">
      <summary className="min-h-11 w-fit cursor-pointer rounded-control py-3 font-semibold text-action-ink">Evidence and sources</summary>
      <div className="grid gap-2">
        <p>{item.explanation}</p>
        {item.evidence.length > 0 && <dl className="grid gap-1">
          {item.evidence.map(({ label, value, unit }) => <div className="flex flex-wrap justify-between gap-x-3" key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="font-semibold tabular-nums">{unit === 'WMO' ? value : unit === 'h' ? `${value} h` : formatMetric(value, unit, 'detailed')}</dd>
          </div>)}
        </dl>}
        {item.missing_inputs.length > 0 && <p className="text-muted">Missing inputs · {item.missing_inputs.join(', ')}</p>}
        <ul className="list-disc space-y-1 ps-4 text-muted">{item.limitations.map((limit) => <li key={limit}>{limit}</li>)}</ul>
        <ul className="flex flex-wrap gap-x-3 gap-y-2">{item.sources.map(({ title, url }) =>
          <li key={url}><a className="text-action-ink underline underline-offset-2" href={url}>{title}</a></li>)}</ul>
        <p className="text-xs text-muted">{item.rule_id} · Rule version {item.rule_version}</p>
      </div>
    </details>
  </article>
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <Card><details>
    <summary className="min-h-11 cursor-pointer rounded-control py-2 font-heading text-lg font-bold">{title}</summary>
    <div className="mt-3 grid gap-3">{children}</div>
  </details></Card>
}

function useExpired(expiry: string | undefined) {
  const [expired, setExpired] = useState<string>()
  useEffect(() => {
    if (!expiry) return
    const timer = window.setTimeout(() => setExpired(expiry), Math.max(0, Date.parse(expiry) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [expiry])
  return expiry !== undefined && expired === expiry
}

export function WeatherIntelligence({ latitude, longitude, forecastRetrievedAt, farmCrops }: Coordinates & {
  forecastRetrievedAt?: string; farmCrops?: readonly string[]
}) {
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
  const timerExpired = useExpired(data?.cache.expires_at)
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
    <h2 id={heading} className="text-xl font-bold">Weather planning and risks</h2>
    {state.status === 'loading' && <Card><Spinner label="Checking weather planning and risks…" /></Card>}
    {state.status === 'error' && <Card><ApiErrorState heading="Weather intelligence unavailable" error={state.error} onRetry={retry} retryLabel="Retry weather intelligence" /></Card>}
    {expired && <Alert variant="warning" heading="Weather planning forecast expired" announcement="polite">
      <Button variant="outline" size="sm" onClick={() => setQuery({ ...query })}>Refresh weather intelligence</Button>
    </Alert>}
    {current && <div className="grid gap-2">
      {forecastRetrievedAt && forecastRetrievedAt !== current.retrieved_at && <Alert heading="Planning and risks use a different forecast snapshot">
        Compare retrieval times when reading the forecast and the planning panels together.
      </Alert>}
      <p className="text-sm text-muted">
        {current.forecast_hours} full upcoming forecast hours · <a className="underline" href={current.provider.url}>{current.provider.name}</a> ·{' '}
        <a className="underline" href={current.provider.license_url}>{current.provider.license}</a>. {current.provider.changes}{' '}
        Retrieved <time dateTime={current.retrieved_at}>{times.instant(current.retrieved_at)}</time>.
      </p>
    </div>}

    <Group title="Farming activity planner">
      <Select label="Farming activity" options={activityOptions} value={query.activity} onChange={(event) => {
        const activity = advisoryCategories.find((item) => item === event.target.value)
        if (activity) setQuery({ ...query, activity })
      }} />
      <p className="text-sm text-muted">Windows with fewer weather concerns rank first. Ties go to the earlier start. Check daylight, field conditions and product labels before acting.</p>
      {current && <>
        {current.planner.incomplete_windows > 0 && <p className="text-sm text-muted">
          Forecast readings are incomplete for {current.planner.incomplete_windows} of {current.planner.assessed_windows} candidate windows.
        </p>}
        {current.planner.windows.length > 0
          ? <ol aria-label="Ranked activity windows" className="grid gap-3 md:grid-cols-2">
            {current.planner.windows.map((window) => <AdvisoryCard key={window.period.start} advisory={window} times={times} window={window} />)}
          </ol>
          : <p role="status">No complete {current.planner.duration_hours}-hour window is available.</p>}
      </>}
    </Group>

    <Group title="Crop-specific weather guidance">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Crop" value={query.crop ?? ''} disabled={!catalog.length} onChange={(event) => chooseCrop(event.target.value)}
          options={[{ value: '', label: 'General weather guidance' }, ...catalog.map(({ id, label }) => ({ value: id, label })),
            { value: 'other', label: 'Other crop' }]} />
        <Select label="Growth stage" value={query.stage ?? ''} disabled={!stages.length}
          onChange={(event) => setQuery({ ...query, stage: event.target.value || undefined })}
          options={[{ value: '', label: 'Unknown or unlisted stage' }, ...stages.map(({ id, label }) => ({ value: id, label }))]} />
        {saved.length > 0 && <Select label="Use a crop from my farm" value="" onChange={(event) => chooseCrop(event.target.value)}
          options={[{ value: '', label: 'Choose a saved crop', disabled: true }, ...saved.map(({ id, label }) => ({ value: id, label }))]} />}
      </div>
      {current && <ExplainWeather item={current.crop_guidance} status={current.crop_guidance.status} times={times} />}
    </Group>

    <Group title="Weather-based disease indicators">
      <p className="text-sm text-muted">Forecast conditions can guide scouting. Confirm suspected disease with a field assessment.</p>
      {current && (current.disease_indicators.length
        ? current.disease_indicators.map((item) => <ExplainWeather key={item.disease} item={item} status={item.status} times={times} />)
        : <p className="text-sm text-muted">Choose potato to check the supported late blight scouting screen.</p>)}
    </Group>

    <Card header={<h3 className="text-lg font-bold">Extreme weather risk indicators</h3>}>
      <p className="text-sm text-muted">FutureCrop forecast screening. Check IMD for official warnings.</p>
      {current && <div className="mt-3 grid gap-3">
        {current.hazards.length === 0 && <p role="status">{current.forecast_hours
          ? 'No risk indicators met the thresholds in the available forecast.'
          : 'No upcoming intervals are available to screen.'}</p>}
        {current.incomplete_hazards.length > 0 && <p className="text-sm text-muted">
          Incomplete coverage · {current.incomplete_hazards.map((hazard) => hazardNames[hazard]).join(', ')}
        </p>}
        {current.hazards.map((item) => <ExplainWeather key={item.hazard + item.period.start} item={item} status={item.status} times={times} />)}
      </div>}
    </Card>
  </section>
}
