import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { ReadOptions } from '../../api/client'
import { getLatestMarketPrices, getMarketFilters, getMarketSeries, marketFields, marketSorts } from '../../api/market'
import type { DailyMarketPrice, LatestMarketPrices, MarketField, MarketFilters, MarketSort, SeriesSummary } from '../../api/market'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { marketDate, marketNumber, marketTime, priceColumns, priceLabels } from './marketFormat'
import { MarketPagination, MarketSources, MarketUnit, PriceValue } from './MarketParts'
import type { SelectedReport } from './insightRules'

const limit = 12
const emptyFilters: MarketFilters = {}
type SelectedPrice = { row: DailyMarketPrice; page: LatestMarketPrices }

function PriceReadings({ row }: { row: DailyMarketPrice }) {
  const { t } = useLocale('market')
  return <dl className="market-price-grid">
    {priceColumns.map((metric, index) => <div key={metric}>
      <dt>{t(priceLabels[index])}</dt>
      <dd><PriceValue value={row[metric]} /></dd>
    </div>)}
  </dl>
}

function ObservationDetails({ selected, canCheckHistory, onHistory }: {
  selected: SelectedPrice | null
  canCheckHistory: boolean
  onHistory: (series: SeriesSummary) => void
}) {
  const { t, locale } = useLocale('market')
  const row = selected?.row
  const seriesId = row?.series.series_id
  const { state, retry } = useApiRequest(useCallback((options: ReadOptions) =>
    canCheckHistory && seriesId
      ? getMarketSeries({ series_id: seriesId, offset: 0, limit: 1 }, options)
      : Promise.resolve(null), [canCheckHistory, seriesId]))
  const exact = state.status === 'success' ? state.data?.records[0] : undefined
  const match = exact && row && exact.series.price_definition === row.series.price_definition &&
    exact.series.currency === row.series.currency && exact.series.price_unit === row.series.price_unit &&
    exact.series.price_unit_verified === row.series.price_unit_verified ? exact : undefined

  return <Card className="market-detail" surface="elevated"
    header={<h2 id="market-observation" tabIndex={-1} className="font-bold">{t('details_title')}</h2>}>
    {!selected || !row ? <p className="text-sm text-muted">{t('no_details')}</p> : <div className="grid gap-3">
      <div className="grid gap-1 wrap-anywhere">
        <p className="font-heading text-xl font-bold">{row.series.commodity}</p>
        <p className="text-sm font-semibold">{row.series.market} · {row.series.district} · {row.series.state}</p>
        <p className="text-sm text-muted">{t('reported')} · <time dateTime={row.observation_date}>{marketDate(row.observation_date, locale)}</time></p>
        <p className="text-xs text-muted">{t('selected_report_scope')}</p>
      </div>
      <div className="grid gap-2">
        <MarketUnit series={row.series} />
        <PriceReadings row={row} />
        {!row.series.price_unit_verified && <p className="text-sm text-warning-ink">{t('unverified_report_help')}</p>}
      </div>
      <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm wrap-anywhere">
          <div><dt className="text-muted">{t('variety')}</dt><dd>{row.series.variety ?? t('not_reported')}</dd></div>
          <div><dt className="text-muted">{t('grade')}</dt><dd>{row.series.grade ?? t('not_reported')}</dd></div>
        <div><dt className="text-muted">{t('report_age')}</dt><dd>{marketNumber(row.days_since_observed, locale)}</dd></div>
        <div><dt className="text-muted">{t('retrieved')}</dt>
          <dd><time dateTime={selected.page.freshness.retrieved_at}>{marketTime(selected.page.freshness.retrieved_at, locale)}</time></dd></div>
      </dl>
      <p className="text-sm text-muted">{t('freshness_' + selected.page.freshness.cache)}</p>
      <MarketSources sources={[selected.page.source]} />
      {canCheckHistory && (state.status === 'loading' ? <Spinner label={t('checking_history')} /> :
        state.status === 'error' ? <ApiErrorState heading={t('check_history_error')} error={state.error} onRetry={retry}
          retryLabel={t('retry')} /> :
          match ? <Link className="inline-flex min-h-11 items-center rounded-control text-sm font-semibold text-action-ink underline"
            to={{ hash: '#market-history' }} onClick={() => onHistory(match)}>{t('view_history')}</Link> :
            <p className="text-sm text-muted">{t('no_exact_history')}</p>)}
      <p className="border-t border-line pt-2 text-xs text-muted">{t('observation_note')}</p>
    </div>}
  </Card>
}

function ObservationPrices({ data, selected, onSelect }: {
  data: LatestMarketPrices
  selected: SelectedPrice | null
  onSelect: (row: DailyMarketPrice) => void
}) {
  const { t, locale } = useLocale('market')
  const open = (row: DailyMarketPrice) => {
    onSelect(row)
    const heading = document.getElementById('market-observation')
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView?.({ block: 'start' })
  }
  const isSelected = (row: DailyMarketPrice) => selected?.row.series.series_id === row.series.series_id &&
    selected.row.observation_date === row.observation_date && priceColumns.every((column) => selected.row[column] === row[column])
  const select = (row: DailyMarketPrice) => <Button size="sm" className="whitespace-nowrap shrink-0" variant={isSelected(row) ? 'secondary' : 'outline'}
    aria-pressed={isSelected(row)}
    aria-label={t('inspect_named', { ...row.series, date: marketDate(row.observation_date, locale),
      variety: row.series.variety ?? t('not_reported'), grade: row.series.grade ?? t('not_reported') })}
    onClick={() => open(row)}>{isSelected(row) ? t('report_selected') : t('inspect')}</Button>

  const cards = (rows: DailyMarketPrice[]) => rows.map((row, index) => <li key={row.series.series_id + '-' + index} className="market-row">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 wrap-anywhere">
        <h3 className="font-bold">{row.series.commodity}</h3>
        <p className="text-sm text-muted">{row.series.market} · {row.series.district} · {row.series.state}</p>
        <p className="mt-0.5 text-xs text-muted">{t('variety')}: {row.series.variety ?? t('not_reported')} · {t('grade')}: {row.series.grade ?? t('not_reported')}</p>
      </div>
      <time className="text-sm text-muted" dateTime={row.observation_date}>{marketDate(row.observation_date, locale)}</time>
    </div>
    <MarketUnit series={row.series} />
    <PriceReadings row={row} />
    <div className="flex justify-end">{select(row)}</div>
  </li>)

  return <>
    <div className="market-daily-table-wrap" role="region" aria-label={t('scroll_prices')} tabIndex={0}>
      <table className="market-daily-table market-table">
        <caption className="sr-only">{t('latest_title')}</caption>
        <thead><tr>
          <th scope="col">{t('market_series')}</th>
          <th scope="col">{t('reported')}</th>
          {priceLabels.map((label) => <th scope="col" key={label}>{t(label)}</th>)}
          <th scope="col">{t('measurement')}</th>
          <th scope="col"><span className="sr-only">{t('details_title')}</span></th>
        </tr></thead>
        <tbody>{data.records.map((row, index) => <tr key={row.series.series_id + '-' + index}>
          <th scope="row">
            <strong>{row.series.commodity}</strong>
            <span>{row.series.market} · {row.series.district} · {row.series.state}</span>
            <span>{t('variety')}: {row.series.variety ?? t('not_reported')} · {t('grade')}: {row.series.grade ?? t('not_reported')}</span>
          </th>
          <td><time dateTime={row.observation_date}>{marketDate(row.observation_date, locale)}</time></td>
          {priceColumns.map((metric) => <td key={metric} className={metric === 'modal_price' ? 'font-bold' : undefined}>
            <PriceValue value={row[metric]} />
          </td>)}
          <td><MarketUnit series={row.series} /></td>
          <td>{select(row)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <ul className="market-daily-cards" aria-label={t('latest_title')}>
      {cards(data.records.slice(0, 4))}
      {data.records.length > 4 && <li>
        <details className="rounded-control border border-line bg-surface">
          <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold text-action-ink">
            {t('more_daily_reports', { count: data.records.length - 4 })}
          </summary>
          <ul className="grid gap-2 px-2 pb-2">{cards(data.records.slice(4))}</ul>
        </details>
      </li>}
    </ul>
  </>
}

export function DailyMarket({ providerUnconfigured, canCheckHistory, onHistory, onReport, onDaily }: {
  providerUnconfigured: boolean
  canCheckHistory: boolean
  onHistory: (series: SeriesSummary) => void
  onReport: (report: SelectedReport) => void
  onDaily: (page: LatestMarketPrices | null) => void
}) {
  const { t, locale } = useLocale('market')
  const [draft, setDraft] = useState<MarketFilters>(emptyFilters)
  const [filters, setFilters] = useState<MarketFilters>(emptyFilters)
  const [pages, setPages] = useState([0])
  const offset = pages.at(-1) ?? 0
  const [sort, setSort] = useState<MarketSort>('newest')
  const [selected, setSelected] = useState<SelectedPrice | null>(null)
  const coverage = useApiRequest(useCallback((options: ReadOptions) => providerUnconfigured ? Promise.resolve(null) :
    getMarketFilters({ ...filters, limit, offset, scope: 'daily_provider' }, options), [filters, offset, providerUnconfigured]))
  const latest = useApiRequest(useCallback((options: ReadOptions) => providerUnconfigured ? Promise.resolve(null) :
    getLatestMarketPrices({ ...filters, limit, offset, sort }, options), [filters, offset, sort, providerUnconfigured]))
  const options = coverage.state.status === 'success' ? coverage.state.data?.options : undefined
  const data = latest.state.status === 'success' ? latest.state.data : undefined
  useEffect(() => { onDaily(data ?? null) }, [data, onDaily])
  const draftChanged = marketFields.some((field) => draft[field] !== filters[field])
  const chosen = marketFields.some((field) => !!draft[field] || !!filters[field])

  function edit(field: MarketField, value: string, index: number) {
    const next: MarketFilters = {}
    for (const previous of marketFields.slice(0, index)) next[previous] = draft[previous]
    if (value) next[field] = value
    setDraft(next)
  }

  return <>
    <section aria-labelledby="market-filters">
      <Card header={<div><h2 id="market-filters" tabIndex={-1} className="text-lg font-bold">{t('daily_filters')}</h2>
        <p className="mt-1 text-sm text-muted">{t('daily_scope')}</p></div>}>
        {providerUnconfigured ? <p className="text-sm text-muted">{t('latest_unconfigured')}</p> : <>
          <form onSubmit={(event) => {
            event.preventDefault()
            if (!draftChanged) return
            setFilters(draft)
            setPages([0])
          }} className="grid gap-4">
            <div className="market-filter-grid">{marketFields.map((field, index) => {
              const matches = options?.filter((row) => marketFields.slice(0, index).every((previous) =>
                !draft[previous] || row[previous] === draft[previous]))
              const choices = [...new Set(matches?.flatMap((row) => row[field] === null ? [] : [row[field]]))]
              const selectedValue = draft[field]
              if (selectedValue && !choices.includes(selectedValue)) choices.unshift(selectedValue)
              return <Select key={field} label={t(field)} value={selectedValue ?? ''}
                disabled={!selectedValue && choices.length === 0}
                options={[{ value: '', label: t('all') }, ...choices.map((value) => ({ value, label: value }))]}
                onChange={(event) => edit(field, event.target.value, index)} />
            })}</div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" disabled={!draftChanged}>{t('apply_filters')}</Button>
              <Button size="sm" variant="ghost" disabled={!chosen} onClick={() => {
                setDraft(emptyFilters)
                setFilters(emptyFilters)
                setPages([0])
              }}>{t('clear_filters')}</Button>
            </div>
          </form>
          <div className="mt-3 grid gap-2 border-t border-line pt-2" role="status">
            <p className="text-sm font-semibold">{t('active_market_filters')}</p>
            {marketFields.some((field) => !!filters[field]) ? <ul className="flex flex-wrap gap-1.5">
              {marketFields.map((field) => filters[field] && <li key={field} className="min-w-0 rounded-control bg-elevated px-2 py-1 text-xs wrap-anywhere">
                {t(field)}: <strong>{filters[field]}</strong>
              </li>)}
            </ul> : <p className="text-sm text-muted">{t('no_market_filters')}</p>}
            {draftChanged && <p className="text-sm text-muted">{t('market_filters_pending')}</p>}
          </div>
          {coverage.state.status === 'loading' && <div className="mt-3"><Spinner label={t('loading_filters')} /></div>}
          {coverage.state.status === 'error' && <div className="mt-3">
            <ApiErrorState heading={t('filter_failure')} error={coverage.state.error} onRetry={coverage.retry} retryLabel={t('retry')} />
          </div>}
          {options?.length === 0 && <p className="mt-3 text-sm text-muted" role="status">{t('filter_empty')}</p>}
        </>}
      </Card>
    </section>
    <div className="market-observation-grid">
      <section aria-labelledby="market-latest">
        <Card header={<div className="market-card-heading">
          <div>
            <h2 id="market-latest" tabIndex={-1} className="text-lg font-bold">{t('latest_title')}</h2>
            <p className="mt-0.5 text-sm text-muted">{t('page_sort_note')}</p>
          </div>
          <Select label={t('sort')} value={sort} disabled={providerUnconfigured} options={marketSorts.map((value) =>
            ({ value, label: t('sort_' + value) }))}
          onChange={(event) => {
            const value = marketSorts.find((item) => item === event.target.value)
            if (value) setSort(value)
          }} />
        </div>}>
          <div className="grid gap-3">
            <p className="text-sm text-muted">{t('observation_note')}</p>
            {providerUnconfigured ? <p className="text-sm text-muted">{t('latest_unconfigured')}</p> :
              latest.state.status === 'loading' ? <Spinner label={t('latest_loading')} /> :
                latest.state.status === 'error' ? <ApiErrorState heading={t('latest_error')} error={latest.state.error}
                  onRetry={() => { latest.retry(); coverage.retry() }} retryLabel={t('retry')} /> : null}
            {data && <>
              {data.freshness.cache === 'stale_fallback' && <Alert variant="warning" announcement="polite"
                heading={t('freshness_stale_fallback')}>{t('stale_explanation')}</Alert>}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
                {data.freshness.cache !== 'stale_fallback' && <Badge variant="info">{t('freshness_' + data.freshness.cache)}</Badge>}
                <span>{t('retrieved')} · <time dateTime={data.freshness.retrieved_at}>{marketTime(data.freshness.retrieved_at, locale)}</time></span>
                {data.freshness.latest_observation_date && <span>{t('latest_reporting_date')} · <time
                  dateTime={data.freshness.latest_observation_date}>{marketDate(data.freshness.latest_observation_date, locale)}</time></span>}
              </div>
              <p className="text-sm font-semibold" role="status">{t('visible_count', {
                shown: marketNumber(data.pagination.returned, locale), total: marketNumber(data.pagination.total, locale),
              })}</p>
              {data.records.length ? <ObservationPrices data={data} selected={selected} onSelect={(row) => {
                setSelected({ row, page: data })
                onReport({ row, freshness: data.freshness, source: data.source })
              }} /> :
                <p className="text-sm text-muted">{t('latest_empty')}</p>}
              {data.invalid_or_out_of_scope > 0 && <p className="text-sm text-muted">{t('excluded_rows')} · {marketNumber(data.invalid_or_out_of_scope, locale)}</p>}
              <MarketPagination info={data.pagination} previousOffset={pages.at(-2) ?? 0} onPage={(page) => {
                setPages((visited) => {
                  const index = visited.indexOf(page)
                  return index === -1 ? [...visited, page] : visited.slice(0, index + 1)
                })
                document.getElementById('market-latest')?.focus()
              }} />
              <div className="grid gap-2 border-t border-line pt-3 text-sm">
                <MarketSources sources={[data.source]} />
              </div>
            </>}
          </div>
        </Card>
      </section>
      <section aria-labelledby="market-observation"><ObservationDetails selected={selected} canCheckHistory={canCheckHistory} onHistory={onHistory} /></section>
    </div>
  </>
}
