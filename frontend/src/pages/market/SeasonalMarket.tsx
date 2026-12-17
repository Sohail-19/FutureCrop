import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import type { MarketSeries } from '../../api/market'
import { getMarketSeasonality } from '../../api/marketAdvanced'
import type { MarketSeasonality } from '../../api/marketAdvanced'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { MarketExplanation, MarketFacts, MarketMessages, MarketSection } from './AdvancedParts'
import { MarketSources, MarketUnit, PriceValue } from './MarketParts'
import { marketDate, marketNumber, marketSeriesLabel } from './marketFormat'

const SeasonalChart = lazy(() => import('./SeasonalChart'))

function SeasonalResults({ result }: { result: MarketSeasonality }) {
  const { t, locale } = useLocale('market')
  const [selection, setSelection] = useState<number>()
  const years = [...new Set(result.monthly.map((entry) => entry.year))].sort((a, b) => b - a)
  const selectedYear = selection ?? result.comparable_years.at(-1)?.year ?? years[0]
  const points = result.monthly.filter((entry) => entry.year === selectedYear)
  const monthDate = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })
  const monthName = (index: number) => monthDate.format(new Date(Date.UTC(2024, index - 1, 1)))
  const list = new Intl.ListFormat(locale)
  const percent = (fraction: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(fraction)
  return <>
    <p className="text-sm font-semibold">{t('season_observations_only')}</p>
    <MarketMessages messages={result.limitations} />
    {result.monthly.length > 0 && <>
      <MarketUnit series={result.series} />
      <MarketFacts items={[
        [t('season_reports'), marketNumber(result.observations, locale)],
        [t('reporting_coverage'), percent(result.reporting_fraction)],
        [t('season_window'), t('snapshot_dates', { first: marketDate(result.start_date, locale), last: marketDate(result.end_date, locale) })],
        [t('matched_year_count'), marketNumber(result.comparable_years.length, locale)],
      ]} />
      {result.status === 'descriptive' && <div className="grid gap-2 rounded-control border border-line bg-elevated p-3 text-sm">
        <p>{t('matched_year_evidence', { count: result.comparable_years.length,
          years: list.format(result.comparable_years.map(({ year }) => String(year))) })}</p>
        {result.relative_high_months.length > 0 && <p>{t('relative_highs', { months: list.format(result.relative_high_months.map(monthName)) })}</p>}
        {result.relative_low_months.length > 0 && <p>{t('relative_lows', { months: list.format(result.relative_low_months.map(monthName)) })}</p>}
        <MarketExplanation title={t('season_annual_reference')}>
          {result.comparable_years.map((entry) => <p key={entry.year}>{entry.year} · <PriceValue value={entry.reference_median} /> INR / {t('quintal')}</p>)}
        </MarketExplanation>
      </div>}
      <Select label={t('season_year')} value={selectedYear} options={years.map((year) => ({ value: String(year), label: String(year) }))}
        onChange={(event) => setSelection(Number(event.target.value))} />
      {points.length > 0 && <Suspense fallback={<Spinner label={t('chart_loading')} />}>
        <SeasonalChart label={t('season_chart', { year: selectedYear })} points={points} />
      </Suspense>}
      <MarketExplanation title={t('season_table')}>
        <div className="max-w-full overflow-auto" tabIndex={0} role="region" aria-label={t('season_table')}>
          <table className="market-table">
            <caption className="sr-only">{t('season_table')}</caption>
            <thead><tr>{['season_month', 'season_median', 'season_quartiles', 'season_extrema', 'season_reports', 'reporting_coverage']
              .map((key) => <th scope="col" key={key}>{t(key)}</th>)}</tr></thead>
            <tbody>{points.map((row) => <tr key={row.period}>
              <th scope="row">{monthName(row.month)}</th><td><PriceValue value={row.median} /></td>
              <td><PriceValue value={row.q25} /> – <PriceValue value={row.q75} /></td>
              <td><PriceValue value={row.minimum} /> – <PriceValue value={row.maximum} /></td>
              <td>{marketNumber(row.count, locale)}</td><td>{percent(row.reporting_fraction)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </MarketExplanation>
      <MarketSources sources={result.sources} compact />
    </>}
  </>
}

export function SeasonalMarket({ series, historyAllowed, research, onEvidence }: {
  series: MarketSeries | undefined; historyAllowed: boolean; research: boolean
  onEvidence: (seasonal: MarketSeasonality | null) => void
}) {
  const { t } = useLocale('market')
  const [requested, setRequested] = useState('')
  const seriesId = historyAllowed && series?.price_unit_verified && series.series_id === requested ? requested : ''
  const { state, retry } = useApiRequest(useCallback((options: ReadOptions) =>
    seriesId ? getMarketSeasonality(seriesId, options) : Promise.resolve(null), [seriesId]))
  const result = state.status === 'success' ? state.data : null
  useEffect(() => { onEvidence(result) }, [result, onEvidence])
  return <MarketSection id="market-seasonal" title={t('season_title')}>
    {!historyAllowed ? <Alert variant="info">{t('season_restricted')}</Alert> : <>
      {research && <p className="text-sm text-muted">{t('local_history')}</p>}
      {series && <p className="text-sm font-semibold wrap-anywhere">{marketSeriesLabel(series, t('not_reported'))}</p>}
      {!series ? <p className="text-sm text-muted">{t('season_pick')}</p> :
        !series.price_unit_verified ? <Alert variant="info">{t('season_unit')}</Alert> :
          !seriesId ? <Button variant="outline" size="sm" className="justify-self-start"
            onClick={() => setRequested(series.series_id)}>{t('load_season')}</Button> : null}
      {seriesId && state.status === 'loading' && <Spinner label={t('season_loading')} />}
      {state.status === 'error' && (state.error.status === 403
        ? <Alert variant="warning">{t('history_restricted')}</Alert>
        : <ApiErrorState heading={t('season_error')} error={state.error} onRetry={retry} retryLabel={t('retry')} />)}
      {result && <SeasonalResults key={result.series.series_id} result={result} />}
    </>}
  </MarketSection>
}
