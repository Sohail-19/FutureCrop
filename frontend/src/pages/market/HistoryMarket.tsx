import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import { getMarketHistory, getMarketSeries, isMarketDate } from '../../api/market'
import type { MarketHistory, MarketStatus, SeriesSummary } from '../../api/market'
import { ApiErrorReference, ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { MarketPagination, MarketSources, MarketUnit, PriceValue } from './MarketParts'
import { dayMs, marketDate, marketNumber, marketSeriesLabel, priceColumns, priceLabels } from './marketFormat'
import { observedQuote } from './marketFinance'
import type { Quote } from './marketFinance'

const MarketChart = lazy(() => import('./MarketChart'))
const seriesLimit = 25
const reportLimit = 100

function ReportTable({ history }: { history: MarketHistory }) {
  const { t, locale } = useLocale('market')
  return <details className="min-w-0 rounded-control border border-line bg-surface px-3 pb-2"
    open={!history.series.series.price_unit_verified || !history.series.quality.historical_visualization || undefined}>
    <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-bold text-action-ink">{t('history_table')}</summary>
    <div className="max-w-full overflow-x-auto" role="region" tabIndex={0} aria-label={t('history_table')}>
    <table className="market-table market-history-table">
      <caption className="sr-only">{t('history_table')}</caption>
      <thead><tr>
        <th scope="col">{t('reported')}</th>
        {priceLabels.map((label) => <th scope="col" key={label}>{t(label)}</th>)}
      </tr></thead>
      <tbody>{history.records.map((row) => <tr key={row.observation_date}>
        <th scope="row"><time dateTime={row.observation_date}>{marketDate(row.observation_date, locale)}</time></th>
        {priceColumns.map((column) => <td key={column}><PriceValue value={row[column]} /></td>)}
      </tr>)}</tbody>
    </table>
    </div>
  </details>
}

function PriceHistory({ chosen, onQuote, onEvidence }: {
  chosen: SeriesSummary; onQuote: (quote: Quote) => void; onEvidence: (history: MarketHistory | null) => void
}) {
  const { t, locale } = useLocale('market')
  const last = chosen.quality.last_date ?? ''
  const first = chosen.quality.first_date ?? ''
  const defaultStart = first && last ? new Date(Math.max(Date.parse(first), Date.parse(last) - 89 * dayMs)).toISOString().slice(0, 10) : ''
  const [draft, setDraft] = useState({ start_date: defaultStart, end_date: last })
  const [window, setWindow] = useState(draft)
  const [offset, setOffset] = useState(0)
  const [invalid, setInvalid] = useState(false)
  const [stagedQuote, setStagedQuote] = useState('')
  const { series_id } = chosen.series
  const { state, retry } = useApiRequest(useCallback((options: ReadOptions) => window.start_date && window.end_date
    ? getMarketHistory({ series_id, ...window, offset, limit: reportLimit }, options) : Promise.resolve(null),
  [series_id, window, offset]))
  const data = state.status === 'success' ? state.data : undefined
  useEffect(() => { onEvidence(data ?? null) }, [data, onEvidence])
  const datesChanged = draft.start_date !== window.start_date || draft.end_date !== window.end_date
  const lastVisible = data?.records.at(-1)

  return <div className="grid gap-4 border-t border-line pt-4">
    <div className="grid gap-2">
      <p className="font-semibold wrap-anywhere">{marketSeriesLabel(chosen.series, t('not_reported'))}</p>
      <MarketUnit series={chosen.series} />
      {first && last && <p className="text-sm text-muted">{t('history_series_coverage', {
        first: marketDate(first, locale), last: marketDate(last, locale),
      })}</p>}
    </div>
    {first && last && <div className="flex flex-wrap gap-2" aria-label={t('range_presets')} role="group">
      {[30, 90, 365].map((days) => <Button key={days} size="sm" variant="ghost" onClick={() => {
        const start_date = new Date(Math.max(Date.parse(first), Date.parse(last) - (days - 1) * dayMs)).toISOString().slice(0, 10)
        const next = { start_date, end_date: last }
        setInvalid(false)
        setDraft(next)
        if (window.start_date !== start_date || window.end_date !== last) setWindow(next)
        setOffset(0)
      }}>{t('preset_days', { count: days })}</Button>)}
    </div>}
    {first && last && <form className="market-date-form" noValidate onSubmit={(event) => {
      event.preventDefault()
      const { start_date, end_date } = draft
      if (!isMarketDate(start_date) || !isMarketDate(end_date) || start_date < first || end_date > last ||
         start_date > end_date || Date.parse(end_date) - Date.parse(start_date) >= 3660 * dayMs) {
        setInvalid(true)
        return
      }
      if (datesChanged) {
        setWindow(draft)
        setOffset(0)
      }
    }}>
      <Input label={t('start_date')} type="date" min={first} max={last} value={draft.start_date}
        error={invalid ? t('date_error') : undefined}
        onChange={(event) => { setInvalid(false); setDraft({ ...draft, start_date: event.target.value }) }} />
      <Input label={t('end_date')} type="date" min={first} max={last} value={draft.end_date}
        onChange={(event) => { setInvalid(false); setDraft({ ...draft, end_date: event.target.value }) }} />
      <Button type="submit" size="sm" className="self-start sm:self-end" disabled={!datesChanged}>{t('show_history')}</Button>
    </form>}
    {state.status === 'loading' && <Spinner label={t('history_price_loading')} />}
    {state.status === 'error' && (state.error.status === 403
      ? <Alert variant="warning" heading={t('history_restricted')}><ApiErrorReference error={state.error} /></Alert>
      : <ApiErrorState heading={t('history_price_error')} error={state.error} onRetry={retry} retryLabel={t('retry')} />)}
    {data && <>
      <p className="text-sm font-semibold">{t('history_display_window', {
        first: marketDate(data.window.start_date, locale), last: marketDate(data.window.end_date, locale),
      })}</p>
      <dl className="market-metrics">
        <div><dt>{t('reporting_coverage')}</dt><dd>{new Intl.NumberFormat(locale, {
          style: 'percent', maximumFractionDigits: 1,
        }).format(data.window.reporting_fraction)}</dd></div>
        <div><dt>{t('reported_days')}</dt><dd>{marketNumber(data.window.observed_days, locale)}</dd></div>
        <div><dt>{t('missing_days')}</dt><dd>{marketNumber(data.window.missing_calendar_days, locale)}</dd></div>
        <div><dt>{t('longest_gap')}</dt><dd>{marketNumber(data.window.longest_gap_days, locale)}</dd></div>
      </dl>
      {data.records.length === 0 ? <p className="text-sm text-muted" role="status">{t('history_price_empty')}</p> : <>
        {data.series.series.price_unit_verified && data.series.quality.historical_visualization
          ? <Suspense fallback={<div className="market-chart"><Spinner label={t('chart_loading')} /></div>}>
            <MarketChart history={data} />
          </Suspense>
          : <Alert variant="info">{t(data.series.series.price_unit_verified ? 'history_insufficient' : 'history_unit_unknown')}</Alert>}
        <ReportTable history={data} />
      </>}
      <p className="text-sm text-muted" role="status">{t('history_reports', {
        shown: marketNumber(data.pagination.returned, locale), total: marketNumber(data.pagination.total, locale),
      })}</p>
      <MarketPagination info={data.pagination} onPage={(page) => {
        document.getElementById('market-history')?.focus()
        setOffset(page)
      }} />
      {lastVisible && data.series.series.price_unit_verified && <div className="grid gap-1">
        <Button variant="outline" size="sm" className="justify-self-start" onClick={() => {
          onQuote(observedQuote('history', lastVisible, data.series.series)); setStagedQuote(lastVisible.observation_date)
        }}>{t('select_history_quote', { date: marketDate(lastVisible.observation_date, locale) })}</Button>
        {stagedQuote === lastVisible.observation_date && <p role="status" className="text-sm text-muted">{t('history_quote_ready')}</p>}
      </div>}
      <MarketSources sources={data.sources} compact />
    </>}
  </div>
}

function HistoryExplorer({ selected, onSelect, onQuote, onEvidence }: {
  selected: SeriesSummary | null
  onSelect: (series: SeriesSummary | null) => void
  onQuote: (quote: Quote) => void
  onEvidence: (history: MarketHistory | null) => void
}) {
  const { t, locale } = useLocale('market')
  const [draft, setDraft] = useState({ commodity: '', market: '' })
  const [search, setSearch] = useState(draft)
  const [variety, setVariety] = useState('')
  const [grade, setGrade] = useState('')
  const [offset, setOffset] = useState(0)
  const { state, retry } = useApiRequest(useCallback((options: ReadOptions) =>
    getMarketSeries({ commodity: search.commodity || undefined, market: search.market || undefined, offset, limit: seriesLimit }, options),
  [search, offset]))

  const data = state.status === 'success' ? state.data : undefined
  const available = data?.records ?? []
  const varieties = [...new Set(available.flatMap(({ series }) => series.variety ? [series.variety] : []))]
  const varietyMatches = available.filter(({ series }) => !variety || series.variety === variety)
  const grades = [...new Set(varietyMatches.flatMap(({ series }) => series.grade ? [series.grade] : []))]
  const series = varietyMatches.filter(({ series }) => !grade || series.grade === grade)
  const selections = series.map(({ series }) => ({ value: series.series_id, label: marketSeriesLabel(series, t('not_reported')) }))
  if (selected && !selections.some(({ value }) => value === selected.series.series_id)) {
    selections.unshift({ value: selected.series.series_id, label: marketSeriesLabel(selected.series, t('not_reported')) })
  }

  function page(next: number) {
    setVariety('')
    setGrade('')
    setOffset(next)
  }

  const query = { commodity: draft.commodity.trim(), market: draft.market.trim() }
  const searchChanged = query.commodity !== search.commodity || query.market !== search.market

  return <div className="grid gap-4">
    <form className="grid gap-3" onSubmit={(event) => {
      event.preventDefault()
      if (searchChanged) { setSearch(query); page(0) }
    }}>
      <p className="text-sm text-muted">{t('history_search_help')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label={t('history_commodity')} value={draft.commodity} maxLength={120}
          onChange={(event) => setDraft({ ...draft, commodity: event.target.value })} />
        <Input label={t('history_market')} value={draft.market} maxLength={120}
          onChange={(event) => setDraft({ ...draft, market: event.target.value })} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!searchChanged}>{t('apply_filters')}</Button>
        {(draft.commodity || draft.market || search.commodity || search.market) && <Button size="sm" variant="ghost" onClick={() => {
          const empty = { commodity: '', market: '' }
          setDraft(empty)
          setSearch(empty)
          page(0)
        }}>{t('history_clear')}</Button>}
      </div>
    </form>
    <fieldset className="grid min-w-0 gap-3 rounded-control border border-line px-3 pb-3 sm:grid-cols-2">
      <legend className="px-1 text-sm font-semibold">{t('history_page_filters')}</legend>
      <Select label={t('variety')} value={variety} options={[{ value: '', label: t('all') },
        ...varieties.map((value) => ({ value, label: value }))]} disabled={!varieties.length}
      onChange={(event) => { setVariety(event.target.value); setGrade('') }} />
      <Select label={t('grade')} value={grade} options={[{ value: '', label: t('all') },
        ...grades.map((value) => ({ value, label: value }))]} disabled={!grades.length}
      onChange={(event) => setGrade(event.target.value)} />
    </fieldset>
    {(data || selected) && <Select label={t('series_title')} value={selected?.series.series_id ?? ''}
      options={[{ value: '', label: t('pick_series') }, ...selections]}
      onChange={(event) => onSelect(series.find(({ series }) => series.series_id === event.target.value) ?? null)} />}
    {state.status === 'loading' && <Spinner label={t('series_loading')} />}
    {state.status === 'error' && (state.error.status === 403
      ? <Alert variant="warning" heading={t('history_restricted')}><ApiErrorReference error={state.error} /></Alert>
      : <ApiErrorState heading={t('series_failure')} error={state.error} onRetry={retry} retryLabel={t('retry')} />)}
    {data && <>
      <p className="text-sm text-muted" role="status">{t('history_count', {
        shown: marketNumber(series.length, locale), total: marketNumber(data.pagination.total, locale),
      })}</p>
      {series.length === 0 && <p className="text-sm text-muted">{t('series_empty')}</p>}
      <MarketPagination info={data.pagination} onPage={(next) => {
        document.getElementById('market-history')?.focus()
        page(next)
      }} />
    </>}
    {selected && <PriceHistory key={selected.series.series_id} chosen={selected} onQuote={onQuote} onEvidence={onEvidence} />}
  </div>
}

export function HistoryMarket({ status, loading, selected, onSelect, onQuote, onEvidence }: {
  status?: MarketStatus
  loading: boolean
  selected: SeriesSummary | null
  onSelect: (series: SeriesSummary | null) => void
  onQuote: (quote: Quote) => void
  onEvidence: (history: MarketHistory | null) => void
}) {
  const { t } = useLocale('market')
  const available = !!status?.snapshot && (status.snapshot_state === 'local_only' || status.snapshot_state === 'public')
  const blockedState = status?.snapshot_state === 'unconfigured' || status?.snapshot_state === 'production_blocked' ||
    status?.snapshot_state === 'unavailable' ? status.snapshot_state : undefined
  return <section aria-labelledby="market-history">
    <Card header={<div><h2 id="market-history" tabIndex={-1} className="text-lg font-bold">{t('history_title')}</h2>
      <p className="mt-1 text-sm text-muted">{t('history_scope')}</p></div>}>
      {loading ? <Spinner label={t('history_loading')} /> : !available ? <Alert variant="info"
        heading={t(blockedState ? 'snapshot_' + blockedState : 'history_status_unknown')}>{t('history_blocked')}</Alert> :
        <div className="grid gap-4">
          {status.snapshot_state === 'local_only' && <Alert variant="warning">{t('local_history')}</Alert>}
          <HistoryExplorer selected={selected} onSelect={onSelect} onQuote={onQuote} onEvidence={onEvidence} />
        </div>}
    </Card>
  </section>
}
