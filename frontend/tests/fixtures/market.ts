import type { ForecastStatus } from '../../src/api/marketAdvanced'

// Synthetic HTTP fixtures for frontend tests only. No fixtures are used to serve market data.
import type { LatestMarketPrices, MarketHistory, MarketPageInfo, MarketSeries, MarketSource, MarketStatus,
  SeriesSummary } from '../../src/api/market'

const id = (character: string) => character.repeat(64)

export const dailySource: MarketSource = {
  identifier: 'test-source', kind: 'ogd_daily', source_url: 'https://provider.example.test/daily',
  license_url: 'https://provider.example.test/license', attribution: 'Synthetic provider fixture',
  local_inspection: true, public_display: 'attributed_raw', redistribution: 'conditional_license',
  model_training: 'review_required',
}
export const historySource: MarketSource = {
  ...dailySource, identifier: id('f'), kind: 'khandelwal_v134', attribution: 'Synthetic historical fixture',
  public_display: 'restricted', redistribution: 'review_required',
}

export const marketFixture: MarketSeries = {
  series_id: id('a'), market_id: id('b'), commodity_id: id('c'), provider_market_id: null,
  provider_commodity_id: null, state: 'Fixture North', district: 'Fixture District', market: 'Fixture Mandi',
  commodity: 'Fixture Potato', variety: 'Desi', grade: 'FAQ', price_definition: 'dmi_reported_wholesale_min_modal_max',
  currency: 'INR', price_unit: null, price_unit_verified: false,
}
export const compatibleFixture: MarketSeries = {
  ...marketFixture, series_id: id('d'), market_id: id('e'), commodity_id: id('7'), district: 'Fixture South District', state: 'Fixture South',
  market: 'Fixture Southern Mandi', commodity: 'Fixture Onion', variety: 'Local', price_unit_verified: true, price_unit: 'quintal',
}
export const historySeries: SeriesSummary = {
  series: compatibleFixture,
  quality: {
    observations: 50, duration_days: 104, first_date: '2026-09-01', last_date: '2026-12-13', historical_visualization: true,
    missing_calendar_days: 54, reporting_fraction: .48, longest_gap_days: 5, duplicates: 0, conflict_dates: 0,
    verified_unit_observations: 50, seasonal_analysis: false, forecast_evaluation: false, forecast_blockers: ['fixture'],
  },
}
export const datasetVersion = id('9')
export const marketStatusFixture: MarketStatus = {
  provider: 'responding', provider_unit_policy: 'unknown_unless_explicit', latest_provider_observation_date: '2026-12-13',
  snapshot_state: 'local_only', forecasting: 'unavailable', seasonal_analysis: 'unavailable',
  snapshot: {
    dataset_version: datasetVersion, schema_version: 1, built_at: '2026-12-14T04:05:06Z', as_of_date: '2026-12-14',
    first_observation_date: '2026-09-01', last_observation_date: '2026-12-13', market_count: 2,
    commodity_count: 2, series_count: 2, observation_count: 75, verified_unit_observations: 50,
    series_with_gaps: 2, series_with_conflicts: 0, seasonal_series_count: 0, forecasting_candidate_count: 0,
    sources: [historySource],
  },
}

const price = {
  min_price: '1950.00', modal_price: '2180.50', max_price: '2400.00', observation_date: '2026-12-13', days_since_observed: 1,
}

export function marketPage(params: URLSearchParams, returned: number, total = returned): MarketPageInfo {
  const offset = Number(params.get('offset'))
  const limit = Number(params.get('limit'))
  return { offset, limit, returned, total, next_offset: offset + limit < total ? offset + limit : null, truncated: false }
}

export function dailyMarketFixture(params: URLSearchParams, cache: LatestMarketPrices['freshness']['cache'] = 'miss'): LatestMarketPrices {
  const offset = Number(params.get('offset'))
  const state = params.get('state')
  let records = [
    { ...price, series: marketFixture },
    { ...price, observation_date: '2026-12-12', days_since_observed: 2, series: compatibleFixture },
  ].filter((record) => !state || record.series.state === state)
  if (offset > 0) records = records.slice(-1)
  if (params.get('sort') === 'oldest') records.reverse()
  return {
    records, source: dailySource, freshness: {
      retrieved_at: '2026-12-14T05:06:07Z', cache, age_seconds: cache === 'stale_fallback' ? 400 : 0, ttl_seconds: 300,
      latest_observation_date: records[0]?.observation_date ?? null,
    },
    pagination: marketPage(params, records.length, state ? records.length : 13), invalid_or_out_of_scope: 0,
    price_definition: 'reported_wholesale_observation', sort_scope: 'provider_page',
  }
}

export function historyMarketFixture(params: URLSearchParams, chosen = historySeries): MarketHistory {
  const start_date = params.get('start_date')!
  const end_date = params.get('end_date')!
  const first = Date.parse(start_date)
  const calendar_days = (Date.parse(end_date) - first) / 86_400_000 + 1
  const dates = [start_date, new Date(first + 3 * 86_400_000).toISOString().slice(0, 10)].filter((date) => date <= end_date)
  const records = dates.map((date) => ({ ...price, observation_date: date, source_ids: [historySource.identifier] }))
  return {
    dataset_version: datasetVersion, series: chosen, records, sources: [historySource],
    window: { start_date, end_date, observed_days: records.length, calendar_days, missing_calendar_days: calendar_days - records.length,
      reporting_fraction: records.length / calendar_days, longest_gap_days: Math.max(0, calendar_days - 4) },
    pagination: marketPage(params, records.length),
  }
}

export function fixtureMarketResponse(url: URL) {
  const params = url.searchParams
  if (url.pathname.endsWith('/data/status')) return marketStatusFixture
  if (url.pathname.endsWith('/forecast/status')) return {
    registry: 'unconfigured', registered_models: 0, evaluated_models: 0, release_reviewed_models: 0,
    production_release_eligible_models: 0, currently_forecastable_models: 0, models: [], reasons: [],
  } satisfies ForecastStatus
  if (url.pathname.endsWith('/prices/latest')) return dailyMarketFixture(params)
  if (url.pathname.endsWith('/filters')) {
    const data = dailyMarketFixture(params)
    return { options: data.records.map((row) => row.series), scope: 'daily_provider', pagination: data.pagination,
      freshness: data.freshness }
  }
  if (url.pathname.endsWith('/series')) {
    const records = !params.has('series_id') || params.get('series_id') === compatibleFixture.series_id ? [historySeries] : []
    return { dataset_version: datasetVersion, records, pagination: marketPage(params, records.length) }
  }
  if (url.pathname.endsWith('/prices/history')) return historyMarketFixture(params)
  return null
}
