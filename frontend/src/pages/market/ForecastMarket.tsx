import type { AvailableMarketForecast, Evaluation, ForecastStatus, Horizon, MarketForecast } from '../../api/marketAdvanced'
import { forecastHorizons } from '../../api/marketAdvanced'
import type { MarketSeries, SeriesSummary } from '../../api/market'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import type { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { MarketExplanation, MarketFacts, MarketMessages, MarketSection } from './AdvancedParts'
import { MarketSources, MarketUnit, PriceValue } from './MarketParts'
import { marketDate, marketNumber, marketSeriesLabel, marketTime } from './marketFormat'

function EvaluationDetails({ evaluation }: { evaluation: Evaluation }) {
  const { t, locale } = useLocale('market')
  const { test_count, test_first_origin, test_last_target, mae, rmse, best_naive_mae, reference_baseline, reference_mae } = evaluation
  return <MarketExplanation title={t('evaluation_title')}>
    <p>{t('evaluation_description', { count: marketNumber(test_count, locale), first: marketDate(test_first_origin, locale),
      last: marketDate(test_last_target, locale) })}</p>
    <MarketFacts items={[
      [t('test_mae'), <PriceValue value={mae} />], [t('test_rmse'), <PriceValue value={rmse} />],
      [t('best_naive'), <PriceValue value={best_naive_mae} />], [t('reference_mae', { name: reference_baseline }), <PriceValue value={reference_mae} />],
    ]} />
    <p>{t('forecast_price_unit')}</p>
  </MarketExplanation>
}

function ForecastRange({ forecast }: { forecast: AvailableMarketForecast }) {
  const { t, locale } = useLocale('market')
  const interval = forecast.interval
  const percent = (ratio: string) => new Intl.NumberFormat(locale, {
    style: 'percent', maximumFractionDigits: 1,
  }).format(Number(ratio))

  return <div className="grid gap-3 rounded-control border border-line bg-elevated p-3">
    <h3 className="font-bold">{t('range_title')}</h3>
    {interval.status === 'unavailable' ? <>
      <p className="text-sm text-muted">{t('range_unavailable')}</p>
      <MarketMessages messages={interval.reasons} />
    </> : <>
      <figure className="grid gap-3">
        <figcaption className="text-sm text-muted">{t('range_intro', { date: marketDate(forecast.target_date, locale) })}</figcaption>
        <div aria-hidden="true" className="market-forecast-range"><span style={{ insetInlineStart:
          ((Number(forecast.predicted_modal_price) - Number(interval.lower)) /
            (Number(interval.upper) - Number(interval.lower)) * 100) + '%',
        }} /></div>
        <MarketFacts items={[
          [t('lower_bound'), <PriceValue value={interval.lower} />], [t('predicted_price'), <PriceValue value={forecast.predicted_modal_price} />],
          [t('upper_bound'), <PriceValue value={interval.upper} />],
        ]} />
      </figure>
      <p className="text-sm">{t('interval_coverage', { nominal: percent(interval.nominal_coverage),
        observed: percent(interval.independent_coverage), count: marketNumber(interval.independent_observations, locale),
        calibration: marketNumber(interval.calibration_observations, locale) })}</p>
      <MarketMessages messages={[interval.limitation]} />
    </>}
  </div>
}

export function ForecastMarket({ catalog, prediction, seriesOptions, chosen, history, horizon, onSeries, onHorizon }: {
  catalog: ReturnType<typeof useApiRequest<ForecastStatus>>
  prediction: ReturnType<typeof useApiRequest<MarketForecast | null>>
  seriesOptions: readonly MarketSeries[]
  chosen?: MarketSeries
  history: SeriesSummary | null
  horizon: Horizon
  onSeries: (id: string) => void
  onHorizon: (horizon: Horizon) => void
}) {
  const { t, locale } = useLocale('market')
  const entry = catalog.state.status === 'success' ? catalog.state.data.models.find((model) =>
    model.series.series_id === chosen?.series_id && model.horizon_days === horizon) : undefined
  const result = prediction.state.status === 'success' ? prediction.state.data : null
  const modelDate = entry?.latest_evaluated_observation
  const historyDate = chosen?.series_id === history?.series.series_id ? history?.quality.last_date : undefined
  const blockers = catalog.state.status === 'success'
    ? entry?.release_blockers.length ? entry.release_blockers : catalog.state.data.reasons : []
  return <MarketSection id="market-forecast" title={t('forecast_title')}>
    {catalog.state.status === 'success' && !entry?.currently_forecastable && <Alert variant="info" heading={t('forecast_unavailable')}>
      <p>{t('forecast_release_summary')}</p>
      <MarketMessages messages={blockers.slice(0, 1)} />
      {!entry && !blockers.length &&
        <p>{t(chosen ? 'forecast_no_exact_model' : 'forecast_pick_help')}</p>}
    </Alert>}
    <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Select label={t('forecast_series')} value={chosen?.series_id ?? ''} disabled={!seriesOptions.length}
        options={[{ value: '', label: t('pick_series') }, ...seriesOptions.map((series) =>
          ({ value: series.series_id, label: marketSeriesLabel(series, t('not_reported')) }))]}
      onChange={(event) => onSeries(event.target.value)} />
      <Select label={t('forecast_horizon')} value={horizon} options={forecastHorizons.map((value) =>
        ({ value: String(value), label: t('days_' + value) }))}
      onChange={(event) => {
        const next = forecastHorizons.find((item) => String(item) === event.target.value)
        if (next) onHorizon(next)
      }} />
    </div>
    {catalog.state.status === 'loading' && <Spinner label={t('forecast_loading')} />}
    {catalog.state.status === 'error' && <ApiErrorState heading={t('forecast_status_error')} error={catalog.state.error}
      onRetry={catalog.retry} retryLabel={t('retry')} />}
    {catalog.state.status === 'success' && <>
      <MarketExplanation title={t('forecast_status_details')}>
        <p className="text-sm text-muted">{t('forecast_counts', {
          evaluated: marketNumber(catalog.state.data.evaluated_models, locale),
          available: marketNumber(catalog.state.data.currently_forecastable_models, locale),
        })}</p>
        {!entry?.currently_forecastable && <MarketMessages messages={blockers.slice(1)} />}
        {!entry?.currently_forecastable && (historyDate || modelDate) && <MarketFacts items={[
          ...(historyDate ? [[t('history_last_report'), marketDate(historyDate, locale)] as const] : []),
          ...(modelDate ? [[t('last_evaluation_report'), marketDate(modelDate, locale)] as const] : []),
        ]} />}
        {!entry?.currently_forecastable && entry?.evaluation && <EvaluationDetails evaluation={entry.evaluation} />}
        <Button className="justify-self-start" size="sm" variant="outline" onClick={catalog.refresh}>{t('refresh_forecast_status')}</Button>
      </MarketExplanation>
    </>}
    {entry?.currently_forecastable && prediction.state.status === 'loading' && <Spinner label={t('prediction_loading')} />}
    {entry?.currently_forecastable && prediction.state.status === 'error' && <ApiErrorState heading={t('prediction_error')}
      error={prediction.state.error} onRetry={prediction.retry} retryLabel={t('retry')} />}
    {result?.status === 'unavailable' && <Alert variant="info" heading={t('forecast_unavailable')}>
      <MarketMessages messages={result.reasons} />
    </Alert>}
    {result?.status === 'available' && <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm text-muted">{t('predicted_price')}</p><p className="text-xl font-bold"><PriceValue value={result.predicted_modal_price} /></p></div>
        <MarketUnit series={result.series} />
      </div>
      <MarketFacts items={[
        [t('forecast_origin'), marketTime(result.origin, locale)], [t('forecast_target'), marketDate(result.target_date, locale)],
        [t('forecast_last_report'), marketDate(result.latest_observation.date, locale)],
        [t('forecast_age'), t('age_limit', { age: result.latest_observation.age_days, max: result.latest_observation.max_age_days })],
      ]} />
      <p className="text-sm text-muted">{t('forecast_model')} · {result.model_name}</p>
      <ForecastRange forecast={result} />
      <EvaluationDetails evaluation={result.evaluation} />
      <MarketSources sources={result.sources} />
      <MarketMessages messages={result.limitations} />
    </>}
  </MarketSection>
}
