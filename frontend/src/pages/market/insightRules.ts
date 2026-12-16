import type { DailyMarketPrice, LatestMarketPrices, MarketHistory, MarketSeries, MarketSource } from '../../api/market'
import type { ForecastStatus, Horizon, MarketForecast, MarketNotice, MarketSeasonality } from '../../api/marketAdvanced'
import { fixedText, parseFixed } from './marketFinance'
import type { Quote } from './marketFinance'

type FactValue =
  | { type: 'text' | 'date' | 'timestamp' | 'amount' | 'label'; value: string }
  | { type: 'count' | 'fraction'; value: number }
  | { type: 'months' | 'years'; value: number[] }

type Message = { key: string; params?: Record<string, FactValue> }
type Fact = { label: string; value: FactValue }
type Period = { start: string; end: string } | { days: number } | null
type Unit = { currency: string | null; unit: string | null; verified: boolean }

export type MarketInsight = {
  id: 'daily-coverage' | 'selected-report' | 'historical-reporting' | 'historical-movement' | 'seasonal-evidence' | 'forecast-eligibility' | 'manual-break-even'
  kind: 'observed' | 'historical' | 'forecast' | 'calculated'
  summary: Message
  facts: Fact[]
  period: Period
  attribution: string
  sources: MarketSource[]
  unit?: Unit
  limitations: Message[]
  notices?: MarketNotice[]
}

export type SelectedReport = { row: DailyMarketPrice; freshness: LatestMarketPrices['freshness']; source: MarketSource }
export type BreakEvenEvidence = { price: string; remaining: string | null; days: number; quoteSource?: Quote['source'] }

export type InsightInputs = {
  daily?: LatestMarketPrices | null
  selected?: SelectedReport | null
  history?: MarketHistory | null
  seasonal?: MarketSeasonality | null
  historySeries?: MarketSeries
  research: boolean
  registry?: ForecastStatus
  forecastSeries?: MarketSeries
  horizon: Horizon
  prediction?: MarketForecast | null
  breakEven?: BreakEvenEvidence | null
}

function fact(label: string, type: 'text' | 'date' | 'timestamp' | 'amount' | 'label', value: string): Fact
function fact(label: string, type: 'count' | 'fraction', value: number): Fact
function fact(label: string, type: 'months' | 'years', value: number[]): Fact
function fact(label: string, type: FactValue['type'], value: FactValue['value']): Fact {
  return { label, value: { type, value } as FactValue }
}

function unit(series: MarketSeries): Unit {
  return { currency: series.currency, unit: series.price_unit, verified: series.price_unit_verified }
}

function matches(a: MarketSeries, b?: MarketSeries) {
  return !!b && a.series_id === b.series_id && a.commodity_id === b.commodity_id && a.market_id === b.market_id &&
    a.price_definition === b.price_definition && a.currency === b.currency && a.price_unit === b.price_unit &&
    a.price_unit_verified === b.price_unit_verified
}

function hasHistoryScope(sources: MarketSource[], research: boolean) {
  return sources.length > 0 && (research || sources.every((source) => source.public_display === 'approved_snapshot'))
}

function dailyCoverage(daily: LatestMarketPrices): MarketInsight {
  const dates = daily.records.map((record) => record.observation_date).sort()
  const markets = new Set(daily.records.map(({ series }) => series.market_id)).size
  const commodities = new Set(daily.records.map(({ series }) => series.commodity_id)).size
  return {
    id: 'daily-coverage', kind: 'observed', attribution: 'official_feed', sources: [daily.source],
    summary: { key: 'insight_daily_summary', params: {
      marketCount: { type: 'count', value: markets }, commodityCount: { type: 'count', value: commodities },
    } },
    period: { start: dates[0], end: dates[dates.length - 1] },
    facts: [fact('latest_reporting_date', 'date', dates[dates.length - 1]), fact('retrieved', 'timestamp', daily.freshness.retrieved_at),
      fact('insight_cache', 'label', 'freshness_' + daily.freshness.cache), fact('insight_provider_matches', 'count', daily.pagination.total)],
    limitations: [{ key: 'insight_page_scope' }, ...(daily.freshness.cache === 'stale_fallback' ? [{ key: 'stale_explanation' }] : [])],
  }
}

function selectedObservation({ row, freshness, source }: SelectedReport): MarketInsight {
  return {
    id: 'selected-report', kind: 'observed', attribution: 'official_feed', sources: [source], unit: unit(row.series),
    summary: { key: row.series.price_unit_verified ? 'insight_selected_verified' : 'insight_selected_unknown',
      params: { commodity: { type: 'text', value: row.series.commodity } } },
    period: { start: row.observation_date, end: row.observation_date },
    facts: [fact('market', 'text', row.series.market), fact('modal', 'amount', row.modal_price),
      fact('report_age', 'count', row.days_since_observed), fact('retrieved', 'timestamp', freshness.retrieved_at),
      fact('insight_cache', 'label', 'freshness_' + freshness.cache)],
    limitations: [{ key: 'insight_single_report' }, ...(!row.series.price_unit_verified ? [{ key: 'measure_note' }] : [])],
  }
}

function historicalEvidence(history: MarketHistory, research: boolean): MarketInsight[] {
  const { records, series, window, sources } = history
  const base = { kind: 'historical' as const, attribution: 'historical_snapshot', sources,
    limitations: research ? [{ key: 'local_history' }] : [] }
  const reporting: MarketInsight = {
    ...base, id: 'historical-reporting',
    summary: { key: 'insight_reporting_summary', params: { reports: { type: 'count', value: window.observed_days },
      days: { type: 'count', value: window.calendar_days } } },
    period: { start: window.start_date, end: window.end_date },
    facts: [fact('reporting_coverage', 'fraction', window.reporting_fraction), fact('missing_days', 'count', window.missing_calendar_days),
      fact('longest_gap', 'count', window.longest_gap_days)],
    limitations: [...base.limitations, { key: 'insight_no_closure_assumption' }],
  }
  const knownSources = new Set(sources.map((source) => source.identifier))
  if (!series.series.price_unit_verified || !series.quality.historical_visualization || records.length < 2 ||
      records.some((row) => !row.source_ids.length || row.source_ids.some((id) => !knownSources.has(id)))) return [reporting]

  const first = records[0]
  const last = records[records.length - 1]
  const prices = records.map((record) => parseFixed(record.modal_price, 8))
  if (prices.some((price) => price === null) || first.observation_date >= last.observation_date) return [reporting]
  const valid = prices as bigint[]
  const difference = valid[valid.length - 1] - valid[0]
  const ordered = [...valid].sort((a, b) => a === b ? 0 : a < b ? -1 : 1)
  const display = (price: bigint) => fixedText(price, 8).replace(/\.?0+$/, '')
  return [reporting, {
    ...base, id: 'historical-movement', unit: unit(series.series),
    summary: { key: difference > 0n ? 'insight_modal_rise' : difference < 0n ? 'insight_modal_fall' : 'insight_modal_flat',
      params: { difference: { type: 'amount', value: display(difference < 0n ? -difference : difference) } } },
    period: { start: first.observation_date, end: last.observation_date },
    facts: [fact('insight_first_modal', 'amount', first.modal_price), fact('insight_last_modal', 'amount', last.modal_price),
      fact('insight_lowest_modal', 'amount', display(ordered[0])),
      fact('insight_highest_modal', 'amount', display(ordered[ordered.length - 1])), fact('season_reports', 'count', records.length)],
    limitations: [...base.limitations, { key: 'insight_observed_page_movement' }],
  }]
}

function seasonalEvidence(seasonal: MarketSeasonality, research: boolean): MarketInsight {
  const years = seasonal.comparable_years.map((row) => row.year)
  const highs = seasonal.relative_high_months
  return {
    id: 'seasonal-evidence', kind: 'historical', attribution: 'historical_snapshot', period: { start: seasonal.start_date, end: seasonal.end_date },
    sources: seasonal.sources, unit: unit(seasonal.series),
    summary: { key: highs.length ? 'insight_season_highs' : years.length ? 'insight_season_matched' : 'insight_season_monthly',
      params: { months: { type: 'months', value: highs }, years: { type: 'count', value: years.length } } },
    facts: [fact('season_reports', 'count', seasonal.observations), fact('reporting_coverage', 'fraction', seasonal.reporting_fraction),
      ...(years.length ? [fact('matched_year_count', 'years', years)] : []),
      ...(seasonal.relative_low_months.length ? [fact('insight_relative_lows', 'months', seasonal.relative_low_months)] : [])],
    limitations: [{ key: 'insight_season_no_recurrence' }, ...(research ? [{ key: 'local_history' }] : [])],
    notices: seasonal.limitations.filter((message) => message.key !== 'market.evidence.historical_only'),
  }
}

function forecastEvidence({ registry, forecastSeries, horizon, prediction }: InsightInputs): MarketInsight | undefined {
  if (!registry || !forecastSeries) return
  const model = registry.models.find((item) => matches(item.series, forecastSeries) && item.horizon_days === horizon)
  const reply = prediction?.horizon_days === horizon ? prediction : undefined
  const released = reply?.status === 'available' && matches(reply.series, forecastSeries) ? reply : undefined
  const unavailable = reply?.status === 'unavailable' && reply.series_id === forecastSeries.series_id ? reply : undefined
  const eligible = model?.currently_forecastable && !unavailable
  const date = released?.target_date ?? model?.latest_evaluated_observation
  return {
    id: 'forecast-eligibility', kind: 'forecast', attribution: 'forecast_readiness', sources: released?.sources ?? [],
    summary: { key: eligible ? 'insight_forecast_eligible' : 'insight_forecast_blocked',
      params: { horizon: { type: 'count', value: horizon } } },
    period: date ? { start: date, end: date } : null,
    facts: [fact('commodity', 'text', forecastSeries.commodity), fact('market', 'text', forecastSeries.market),
      ...(released ? [fact('forecast_target', 'date', released.target_date)] : date ? [fact('last_evaluation_report', 'date', date)] : [])],
    limitations: [{ key: eligible ? 'insight_forecast_estimate' : 'insight_no_forecast_signal' }],
    notices: unavailable?.reasons ?? (model?.release_blockers.length ? model.release_blockers : registry.reasons),
    unit: released ? unit(released.series) : undefined,
  }
}

function breakEvenEvidence(scenario: BreakEvenEvidence): MarketInsight {
  return {
    id: 'manual-break-even', kind: 'calculated', attribution: scenario.quoteSource ? 'quote_' + scenario.quoteSource : 'quote_manual',
    sources: [], period: { days: scenario.days },
    summary: { key: 'insight_break_even_summary', params: { price: { type: 'amount', value: scenario.price } } },
    unit: { currency: 'INR', unit: 'quintal', verified: true },
    facts: [fact('wait_days', 'count', scenario.days),
      ...(scenario.remaining ? [fact('insight_remaining_quintal', 'amount', scenario.remaining)] : [])],
    limitations: [{ key: 'insight_scenario_only' }],
  }
}

export function buildMarketInsights(inputs: InsightInputs): MarketInsight[] {
  const { daily, selected, history, seasonal, historySeries, research, breakEven } = inputs
  const entries: MarketInsight[] = []
  if (daily?.records.length && daily.source.public_display === 'attributed_raw' && daily.source.kind === 'ogd_daily') entries.push(dailyCoverage(daily))
  if (selected?.source.public_display === 'attributed_raw' && selected.source.kind === 'ogd_daily') entries.push(selectedObservation(selected))
  if (history && matches(history.series.series, historySeries) && hasHistoryScope(history.sources, research)) {
    entries.push(...historicalEvidence(history, research))
  }
  if (seasonal?.monthly.length && seasonal.series.price_unit_verified && matches(seasonal.series, historySeries) &&
      hasHistoryScope(seasonal.sources, research)) entries.push(seasonalEvidence(seasonal, research))
  const forecast = forecastEvidence(inputs)
  if (forecast) entries.push(forecast)
  if (breakEven) entries.push(breakEvenEvidence(breakEven))
  return entries
}
