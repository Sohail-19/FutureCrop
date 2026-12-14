import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isRecord } from './validators'

export const marketFields = ['state', 'district', 'market', 'commodity', 'variety', 'grade'] as const
export type MarketField = typeof marketFields[number]
export type MarketFilters = Partial<Record<MarketField, string>>
export const marketSorts = ['newest', 'oldest', 'commodity', 'market'] as const
export type MarketSort = typeof marketSorts[number]
export type MarketScope = 'daily_provider' | 'historical_snapshot'
type MarketPageQuery = MarketFilters & { offset: number; limit: number }
type SeriesQuery = MarketPageQuery & { series_id?: string; market_id?: string; commodity_id?: string }
export type HistoryQuery = { series_id: string; start_date: string; end_date: string; offset: number; limit: number }

export type MarketSeries = Record<'state' | 'district' | 'market' | 'commodity', string> & {
  market_id: string
  commodity_id: string
  provider_market_id: string | null
  provider_commodity_id: string | null
  series_id: string
  variety: string | null
  grade: string | null
  price_definition: string
  currency: string | null
  price_unit: string | null
  price_unit_verified: boolean
}

export type MarketPageInfo = {
  offset: number; limit: number; returned: number; total: number; next_offset: number | null; truncated: boolean
}

export type MarketSource = {
  identifier: string
  kind: string
  source_url: string | null
  license_url: string | null
  attribution: string
  local_inspection: boolean
  public_display: 'attributed_raw' | 'approved_snapshot' | 'restricted'
  redistribution: 'conditional_license' | 'review_required'
  model_training: 'review_required'
}

export type MarketFreshness = {
  retrieved_at: string
  cache: 'miss' | 'hit' | 'stale_fallback'
  age_seconds: number
  ttl_seconds: number
  latest_observation_date: string | null
}

export type MarketPrice = {
  observation_date: string; min_price: string | null; modal_price: string; max_price: string | null
}
export type DailyMarketPrice = MarketPrice & { series: MarketSeries; days_since_observed: number }
export type LatestMarketPrices = {
  records: DailyMarketPrice[]
  source: MarketSource
  freshness: MarketFreshness
  pagination: MarketPageInfo
  invalid_or_out_of_scope: number
  price_definition: 'reported_wholesale_observation'
  sort_scope: 'provider_page'
}

export type SeriesSummary = {
  series: MarketSeries
  quality: {
    observations: number; first_date: string | null; last_date: string | null; duration_days: number
    reporting_fraction: number; missing_calendar_days: number; longest_gap_days: number; duplicates: number
    conflict_dates: number; verified_unit_observations: number; historical_visualization: boolean
    seasonal_analysis: boolean; forecast_evaluation: boolean; forecast_blockers: string[]
  }
}
type HistoricalSeries = { dataset_version: string; records: SeriesSummary[]; pagination: MarketPageInfo }
type MarketCoverage = {
  scope: MarketScope; options: MarketSeries[]; freshness: MarketFreshness | null; pagination: MarketPageInfo
}

export type MarketHistory = {
  dataset_version: string
  series: SeriesSummary
  records: (MarketPrice & { source_ids: string[] })[]
  sources: MarketSource[]
  window: {
    start_date: string; end_date: string; observed_days: number; calendar_days: number
    missing_calendar_days: number; reporting_fraction: number; longest_gap_days: number
  }
  pagination: MarketPageInfo
}

export type MarketStatus = {
  provider: 'unconfigured' | 'configured' | 'responding' | 'rate_limited' | 'unavailable'
  provider_unit_policy: 'unknown_unless_explicit'
  latest_provider_observation_date: string | null
  snapshot_state: 'unconfigured' | 'unavailable' | 'production_blocked' | 'local_only' | 'public'
  snapshot: {
    dataset_version: string; schema_version: number; built_at: string; as_of_date: string
    first_observation_date: string | null; last_observation_date: string | null; market_count: number
    commodity_count: number; series_count: number; observation_count: number; verified_unit_observations: number
    series_with_gaps: number; series_with_conflicts: number; seasonal_series_count: number
    forecasting_candidate_count: number; sources: MarketSource[]
  } | null
  forecasting: 'unavailable'
  seasonal_analysis: 'unavailable'
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 1000
const nullableText = (value: unknown) => value === null || text(value)
export const isMarketId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const fraction = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1
const bool = (value: unknown) => typeof value === 'boolean'

export function isMarketDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value + 'T')
}

const nullableDate = (value: unknown) => value === null || isMarketDate(value)
export const isMarketTimestamp = (value: unknown) => typeof value === 'string' && isMarketDate(value.slice(0, 10)) &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value))

function isSourceLink(value: unknown) {
  if (value === null) return true
  if (!text(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.search
  } catch {
    return false
  }
}

export function isMarketSource(value: unknown): value is MarketSource {
  return isRecord(value) && text(value.identifier) && text(value.kind) && text(value.attribution) &&
    isSourceLink(value.source_url) && isSourceLink(value.license_url) && bool(value.local_inspection) &&
    ['attributed_raw', 'approved_snapshot', 'restricted'].some((scope) => value.public_display === scope) &&
    ['conditional_license', 'review_required'].some((policy) => value.redistribution === policy) &&
    value.model_training === 'review_required'
}

export function isMarketSeries(value: unknown): value is MarketSeries {
  return isRecord(value) && isMarketId(value.series_id) && isMarketId(value.market_id) && isMarketId(value.commodity_id) &&
    [value.state, value.district, value.market, value.commodity, value.price_definition].every(text) &&
    [value.variety, value.grade, value.currency, value.price_unit, value.provider_commodity_id, value.provider_market_id].every(nullableText) &&
    bool(value.price_unit_verified) && (!value.price_unit_verified || !!value.currency && !!value.price_unit)
}

function isPagination(value: unknown): value is MarketPageInfo {
  return isRecord(value) && count(value.offset) && value.offset <= 10_000 && count(value.limit) &&
    value.limit >= 1 && value.limit <= 100 && count(value.returned) && value.returned <= value.limit &&
    count(value.total) && bool(value.truncated) && (value.next_offset === null ||
      count(value.next_offset) && value.next_offset > value.offset && value.next_offset <= 10_000 &&
      value.next_offset <= value.offset + value.limit && value.next_offset < value.total)
}

function matchesPage(page: MarketPageInfo, query: { offset: number; limit: number }, length: number) {
  return page.offset === query.offset && page.limit === query.limit && page.returned === length &&
    length <= Math.max(0, page.total - page.offset)
}

function isFreshness(value: unknown): value is MarketFreshness {
  return isRecord(value) && isMarketTimestamp(value.retrieved_at) && nullableDate(value.latest_observation_date) &&
    count(value.age_seconds) && count(value.ttl_seconds) && value.ttl_seconds > 0 &&
    ['miss', 'hit', 'stale_fallback'].some((kind) => kind === value.cache)
}

const positiveDecimal = (value: unknown): value is string => typeof value === 'string' && value.length <= 60 &&
  /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value)) && Number(value) > 0

function isPrice(value: unknown): value is MarketPrice {
  return isRecord(value) && isMarketDate(value.observation_date) && positiveDecimal(value.modal_price) &&
    (value.min_price === null || positiveDecimal(value.min_price) && Number(value.min_price) <= Number(value.modal_price)) &&
    (value.max_price === null || positiveDecimal(value.max_price) && Number(value.max_price) >= Number(value.modal_price))
}

function isDailyPrice(value: unknown): value is DailyMarketPrice {
  return isRecord(value) && isMarketSeries(value.series) && count(value.days_since_observed) && isPrice(value)
}

function isLatest(value: unknown): value is LatestMarketPrices {
  return isRecord(value) && isPagination(value.pagination) && isMarketSource(value.source) && isFreshness(value.freshness) &&
    value.source.public_display === 'attributed_raw' && count(value.invalid_or_out_of_scope) &&
    value.price_definition === 'reported_wholesale_observation' && value.sort_scope === 'provider_page' &&
    Array.isArray(value.records) && value.records.length <= value.pagination.limit && value.records.every(isDailyPrice)
}

function isSummary(value: unknown): value is SeriesSummary {
  if (!isRecord(value) || !isMarketSeries(value.series) || !isRecord(value.quality)) return false
  const q = value.quality
  return [q.observations, q.duration_days, q.missing_calendar_days, q.longest_gap_days, q.duplicates,
    q.conflict_dates, q.verified_unit_observations].every(count) && nullableDate(q.first_date) &&
    nullableDate(q.last_date) && fraction(q.reporting_fraction) &&
    [q.historical_visualization, q.seasonal_analysis, q.forecast_evaluation].every(bool) &&
    Array.isArray(q.forecast_blockers) && q.forecast_blockers.every(text)
}

function isHistoricalSeries(value: unknown): value is HistoricalSeries {
  return isRecord(value) && isMarketId(value.dataset_version) && isPagination(value.pagination) &&
    Array.isArray(value.records) && value.records.length <= value.pagination.limit && value.records.every(isSummary)
}

function isCoverage(value: unknown): value is MarketCoverage {
  if (!isRecord(value) || !isPagination(value.pagination) || !Array.isArray(value.options) ||
      value.options.length > value.pagination.limit || !value.options.every(isMarketSeries)) return false
  return value.scope === 'daily_provider' ? isFreshness(value.freshness) :
    value.scope === 'historical_snapshot' && value.freshness === null
}

function isHistoryPrice(value: unknown): value is MarketHistory['records'][number] {
  return isRecord(value) && Array.isArray(value.source_ids) && value.source_ids.length > 0 &&
    value.source_ids.every(isMarketId) && isPrice(value)
}

function isHistory(value: unknown): value is MarketHistory {
  if (!isRecord(value) || !isMarketId(value.dataset_version) || !isSummary(value.series) ||
      !isPagination(value.pagination) || !isRecord(value.window) || !Array.isArray(value.sources) ||
      !value.sources.every(isMarketSource) || !Array.isArray(value.records) || value.records.length > value.pagination.limit ||
      !value.records.every(isHistoryPrice)) return false
  const w = value.window
  const sources = new Set(value.sources.map((source) => source.identifier))
  return isMarketDate(w.start_date) && isMarketDate(w.end_date) && w.start_date <= w.end_date &&
    count(w.observed_days) && count(w.calendar_days) && w.calendar_days <= 3660 && count(w.missing_calendar_days) &&
    w.observed_days + w.missing_calendar_days === w.calendar_days && count(w.longest_gap_days) &&
    fraction(w.reporting_fraction) && value.pagination.total === w.observed_days &&
    value.records.every((row, index, rows) => row.source_ids.every((source) => sources.has(source)) &&
      row.observation_date >= String(w.start_date) && row.observation_date <= String(w.end_date) &&
      (index === 0 || rows[index - 1].observation_date < row.observation_date))
}

function isSnapshot(value: unknown): value is NonNullable<MarketStatus['snapshot']> {
  return isRecord(value) && isMarketId(value.dataset_version) && count(value.schema_version) && isMarketTimestamp(value.built_at) &&
    isMarketDate(value.as_of_date) && nullableDate(value.first_observation_date) && nullableDate(value.last_observation_date) &&
    [value.market_count, value.commodity_count, value.series_count, value.observation_count, value.verified_unit_observations,
      value.series_with_gaps, value.series_with_conflicts, value.seasonal_series_count, value.forecasting_candidate_count].every(count) &&
    Array.isArray(value.sources) && value.sources.every(isMarketSource)
}

function isMarketStatus(value: unknown): value is MarketStatus {
  return isRecord(value) &&
    ['unconfigured', 'configured', 'responding', 'rate_limited', 'unavailable'].some((state) => value.provider === state) &&
    value.provider_unit_policy === 'unknown_unless_explicit' && nullableDate(value.latest_provider_observation_date) &&
    ['unconfigured', 'unavailable', 'production_blocked', 'local_only', 'public'].some((state) => value.snapshot_state === state) &&
    (value.snapshot === null || isSnapshot(value.snapshot) && ['local_only', 'public'].some((state) => value.snapshot_state === state)) &&
    value.forecasting === 'unavailable' && value.seasonal_analysis === 'unavailable'
}

const base = '/api/v1/market'

export function getLatestMarketPrices(query: MarketPageQuery & { sort: MarketSort }, options?: ReadOptions) {
  return requestJson(base + '/prices/latest', (value): value is LatestMarketPrices =>
    isLatest(value) && matchesPage(value.pagination, query, value.records.length), { ...options, query })
}

export function getMarketFilters(query: SeriesQuery & { scope: MarketScope }, options?: ReadOptions) {
  return requestJson(base + '/filters', (value): value is MarketCoverage =>
    isCoverage(value) && value.scope === query.scope && matchesPage(value.pagination, query, value.options.length),
  { ...options, query })
}

export function getMarketSeries(query: SeriesQuery, options?: ReadOptions) {
  return requestJson(base + '/series', (value): value is HistoricalSeries =>
    isHistoricalSeries(value) && matchesPage(value.pagination, query, value.records.length) &&
    (!query.series_id || value.records.every(({ series }) => series.series_id === query.series_id)),
  { ...options, query })
}

export function getMarketHistory(query: HistoryQuery, options?: ReadOptions) {
  return requestJson(base + '/prices/history', (value): value is MarketHistory => isHistory(value) &&
    value.series.series.series_id === query.series_id && value.window.start_date === query.start_date &&
    value.window.end_date === query.end_date && matchesPage(value.pagination, query, value.records.length), { ...options, query })
}

export function getMarketStatus(options?: ReadOptions) {
  return requestJson(base + '/data/status', isMarketStatus, options)
}
