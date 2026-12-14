import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isMarketDate, isMarketId, isMarketSeries, isMarketSource, isMarketTimestamp } from './market'
import type { MarketSeries, MarketSource } from './market'
import { isRecord } from './validators'

export const forecastHorizons = [1, 3, 7] as const
export type Horizon = typeof forecastHorizons[number]
export type ForecastQuery = { series_id: string; horizon_days: Horizon }

export type MarketNotice = { key: string; params: Record<string, string | number>; english: string; hindi: string }

export type Evaluation = {
  test_count: number
  test_first_origin: string
  test_last_target: string
  mae: string
  rmse: string
  reference_baseline: string
  reference_mae: string
  best_naive_mae: string
  fit_median: string
  material_shift: boolean
}

type Calibration = {
  count: number; tuning_last_target: string; first_origin: string; last_target: string
  nominal_coverage: string; radius: string | null; independent_coverage: string | null
  independent_count: number; mean_width: string | null
}

type ForecastModel = {
  evidence_stage: 'trained_research' | 'evaluated_historical' | 'release_reviewed'
  model_id: string; version: string; model_name: string; model_type: string; series: MarketSeries
  horizon_days: Horizon; training_first_date: string; training_last_date: string; latest_evaluated_observation: string
  dataset_version: string; dataset_sha256: string; artifact_sha256: string; source_eligibility: string
  evaluation: Evaluation | null; calibration: Calibration | null; production_release_eligible: boolean
  currently_forecastable: boolean; release_blockers: MarketNotice[]
}

export type ForecastStatus = {
  registry: 'unconfigured' | 'invalid' | 'loaded'
  registered_models: number; evaluated_models: number; release_reviewed_models: number
  production_release_eligible_models: number; currently_forecastable_models: number
  models: ForecastModel[]; reasons: MarketNotice[]
}

type AvailableInterval = {
  status: 'available'; lower: string; upper: string; nominal_coverage: string; independent_coverage: string
  calibration_observations: number; independent_observations: number; limitation: MarketNotice
}
type ForecastInterval = AvailableInterval | { status: 'unavailable'; reasons: MarketNotice[] }

export type AvailableMarketForecast = {
  status: 'available'; series: MarketSeries; origin: string; target_date: string; horizon_days: Horizon
  latest_observation: { date: string; modal_price: string; first_published_at: string; version_published_at: string;
    age_days: number; max_age_days: number }
  predicted_modal_price: string; currency: 'INR'; price_unit: 'quintal'; model_id: string; model_version: string
  model_name: string; model_type: string; evaluation: Evaluation; sources: MarketSource[]
  interval: ForecastInterval; limitations: MarketNotice[]
}
type UnavailableMarketForecast = { status: 'unavailable'; series_id: string; horizon_days: Horizon; reasons: MarketNotice[] }
export type MarketForecast = AvailableMarketForecast | UnavailableMarketForecast

export type SeasonalMonth = {
  period: string; year: number; month: number; count: number; calendar_days: number; reporting_fraction: number
  median: string; q25: string; q75: string; minimum: string; maximum: string
}
export type MarketSeasonality = {
  status: 'descriptive' | 'monthly_only' | 'unavailable'; dataset_version: string; series: MarketSeries
  start_date: string; end_date: string; observations: number; calendar_days: number; reporting_fraction: number
  sources: MarketSource[]; monthly: SeasonalMonth[]
  comparable_years: { year: number; reference_median: string; monthly_deviations: Record<string, string> }[]
  relative_high_months: number[]; relative_low_months: number[]; recurring_pattern_validated: false
  limitations: MarketNotice[]
}

export type MarketDecisionInput = Partial<ForecastQuery> & {
  quantity_quintals: string
  storage_inr: string
  transport_inr: string
  handling_inr: string
  loss_percent: string
  entered_current_price?: { amount: string; currency: 'INR'; price_unit: 'quintal' }
}

const decisionAmounts = ['sell_now_gross_inr', 'sellable_after_wait_quintals', 'waiting_cost_inr',
  'break_even_future_price_inr_per_quintal', 'future_gross_inr', 'net_difference_inr', 'downside_net_difference_inr',
  'upside_net_difference_inr'] as const

export type MarketDecision = {
  outcome: 'sell_now_preferable' | 'wait_may_be_preferable' | 'inconclusive' | 'forecast_unavailable' | 'insufficient_inputs'
  explanation: MarketNotice; limitations: MarketNotice[]
  amounts: Record<typeof decisionAmounts[number], string | null> & {
    currency: 'INR'; current_price_basis: 'user_entered' | 'verified_observation' | null
  }
  forecast: MarketForecast | null
}

const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 1000
const decimal = (value: unknown): value is string => text(value) && value.length <= 64 &&
  /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value))
const nonnegative = (value: unknown): value is string => decimal(value) && Number(value) >= 0
const positive = (value: unknown): value is string => decimal(value) && Number(value) > 0
const ratio = (value: unknown) => nonnegative(value) && Number(value) <= 1
const fraction = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1
const month = (value: unknown): value is number => integer(value) && value >= 1 && value <= 12
const year = (value: unknown): value is number => integer(value) && value >= 1900 && value <= 2100
const horizon = (value: unknown): value is Horizon => forecastHorizons.some((item) => item === value)
const verified = (series: MarketSeries) => series.currency === 'INR' && series.price_unit === 'quintal' && series.price_unit_verified

function isNotice(value: unknown): value is MarketNotice {
  return isRecord(value) && text(value.key) && /^market\.evidence\.[a-z_]+$/.test(value.key) &&
    text(value.english) && text(value.hindi) && isRecord(value.params) &&
    Object.values(value.params).every((item) => text(item) || typeof item === 'number' && Number.isFinite(item))
}
const notices = (value: unknown): value is MarketNotice[] => Array.isArray(value) && value.length <= 64 && value.every(isNotice)
const sources = (value: unknown): value is MarketSource[] => Array.isArray(value) && value.length <= 256 && value.every(isMarketSource)

function isEvaluation(value: unknown): value is Evaluation {
  return isRecord(value) && integer(value.test_count) && value.test_count > 0 &&
    isMarketDate(value.test_first_origin) && isMarketDate(value.test_last_target) &&
    value.test_first_origin < value.test_last_target && text(value.reference_baseline) &&
    [value.mae, value.rmse, value.reference_mae, value.best_naive_mae].every(nonnegative) &&
    positive(value.fit_median) && typeof value.material_shift === 'boolean'
}
function isCalibration(value: unknown): value is Calibration {
  return isRecord(value) && integer(value.count) && integer(value.independent_count) &&
    [value.tuning_last_target, value.first_origin, value.last_target].every(isMarketDate) &&
    ratio(value.nominal_coverage) && (value.independent_coverage === null || ratio(value.independent_coverage)) &&
    [value.radius, value.mean_width].every((item) => item === null || nonnegative(item))
}

function isModel(value: unknown): value is ForecastModel {
  return isRecord(value) && isMarketSeries(value.series) && horizon(value.horizon_days) &&
    ['trained_research', 'evaluated_historical', 'release_reviewed'].some((item) => value.evidence_stage === item) &&
    [value.model_id, value.version, value.dataset_version, value.dataset_sha256, value.artifact_sha256].every(isMarketId) &&
    [value.model_name, value.model_type, value.source_eligibility].every(text) &&
    [value.training_first_date, value.training_last_date, value.latest_evaluated_observation].every(isMarketDate) &&
    (value.evaluation === null || isEvaluation(value.evaluation)) && (value.calibration === null || isCalibration(value.calibration)) &&
    typeof value.production_release_eligible === 'boolean' && typeof value.currently_forecastable === 'boolean' &&
    (!value.currently_forecastable || value.production_release_eligible && verified(value.series) &&
      value.evidence_stage === 'release_reviewed' && !!value.evaluation) && notices(value.release_blockers)
}
function isForecastStatus(value: unknown): value is ForecastStatus {
  if (!isRecord(value) || !['unconfigured', 'invalid', 'loaded'].some((item) => value.registry === item) ||
      !integer(value.registered_models) || value.registered_models > 256 || !integer(value.evaluated_models) ||
      !integer(value.release_reviewed_models) || !integer(value.production_release_eligible_models) ||
      !integer(value.currently_forecastable_models) || !Array.isArray(value.models) ||
      value.models.length > value.registered_models || !value.models.every(isModel) || !notices(value.reasons)) return false
  return value.currently_forecastable_models <= value.production_release_eligible_models &&
    value.production_release_eligible_models <= value.release_reviewed_models && value.release_reviewed_models <= value.registered_models &&
    value.evaluated_models <= value.registered_models &&
    value.models.filter((model) => model.currently_forecastable).length <= value.currently_forecastable_models &&
    new Set(value.models.map((model) => model.series.series_id + model.horizon_days)).size === value.models.length
}

function isInterval(value: unknown, point: string): value is ForecastInterval {
  return isRecord(value) && (value.status === 'unavailable' ? notices(value.reasons) && value.reasons.length > 0 :
    value.status === 'available' && nonnegative(value.lower) && positive(value.upper) &&
    Number(value.lower) < Number(value.upper) && Number(value.lower) <= Number(point) && Number(point) <= Number(value.upper) &&
    ratio(value.nominal_coverage) && ratio(value.independent_coverage) &&
    integer(value.calibration_observations) && integer(value.independent_observations) && isNotice(value.limitation))
}

function isForecast(value: unknown): value is MarketForecast {
  if (!isRecord(value) || !horizon(value.horizon_days)) return false
  if (value.status === 'unavailable') return isMarketId(value.series_id) && notices(value.reasons) && value.reasons.length > 0
  if (value.status !== 'available' || !isMarketSeries(value.series) || !verified(value.series) || value.currency !== 'INR' ||
      value.price_unit !== 'quintal' || !isMarketTimestamp(value.origin) || !isMarketDate(value.target_date) ||
      !isMarketId(value.model_id) || !isMarketId(value.model_version) || !text(value.model_name) || !text(value.model_type) ||
      !isEvaluation(value.evaluation) || !positive(value.predicted_modal_price) || !isInterval(value.interval, value.predicted_modal_price) ||
      !sources(value.sources) || !value.sources.length || !value.sources.every((source) => source.public_display === 'approved_snapshot') ||
      !notices(value.limitations) || !isRecord(value.latest_observation)) return false
  const latest = value.latest_observation
  return isMarketDate(latest.date) && latest.date < String(value.origin).slice(0, 10) && positive(latest.modal_price) &&
    isMarketTimestamp(latest.first_published_at) && isMarketTimestamp(latest.version_published_at) &&
    integer(latest.age_days) && integer(latest.max_age_days) && latest.age_days > 0 && latest.age_days <= latest.max_age_days
}

function isMonth(value: unknown): value is SeasonalMonth {
  if (!isRecord(value) || !year(value.year) || !month(value.month) || !integer(value.count) || value.count === 0 ||
      !integer(value.calendar_days) || value.count > value.calendar_days || value.calendar_days > 31 ||
      !fraction(value.reporting_fraction) || ![value.minimum, value.q25, value.median, value.q75, value.maximum].every(positive)) return false
  const prices = [value.minimum, value.q25, value.median, value.q75, value.maximum].map(Number)
  return value.period === value.year + '-' + String(value.month).padStart(2, '0') &&
    prices.slice(1).every((price, i) => price >= prices[i])
}
function isComparable(value: unknown): value is MarketSeasonality['comparable_years'][number] {
  return isRecord(value) && year(value.year) && positive(value.reference_median) && isRecord(value.monthly_deviations) &&
    Object.keys(value.monthly_deviations).length === 12 &&
    Array.from({ length: 12 }, (_, i) => i + 1).every((index) => decimal((value.monthly_deviations as Record<string, unknown>)[index]))
}
function isSeasonality(value: unknown): value is MarketSeasonality {
  if (!isRecord(value) || !isMarketSeries(value.series) || !isMarketId(value.dataset_version) ||
      !isMarketDate(value.start_date) || !isMarketDate(value.end_date) || value.start_date > value.end_date ||
      !integer(value.observations) || !integer(value.calendar_days) || !fraction(value.reporting_fraction) ||
      value.observations > value.calendar_days || value.calendar_days > 3660 || !sources(value.sources) ||
      !Array.isArray(value.monthly) || value.monthly.length > 122 || !value.monthly.every(isMonth) ||
      !Array.isArray(value.comparable_years) || !value.comparable_years.every(isComparable) || value.recurring_pattern_validated !== false ||
      !Array.isArray(value.relative_high_months) || !value.relative_high_months.every(month) ||
      !Array.isArray(value.relative_low_months) || !value.relative_low_months.every(month) || !notices(value.limitations)) return false
  if (new Set(value.monthly.map((entry) => entry.period)).size !== value.monthly.length) return false
  if (value.status === 'descriptive') return verified(value.series) && value.comparable_years.length >= 2 && value.monthly.length > 0
  return value.comparable_years.length === 0 && value.relative_high_months.length === 0 && value.relative_low_months.length === 0 &&
    (value.status === 'monthly_only' ? verified(value.series) && value.monthly.length > 0 :
      value.status === 'unavailable' && value.monthly.length === 0)
}

function isDecision(value: unknown, query: MarketDecisionInput): value is MarketDecision {
  if (!isRecord(value) || !isRecord(value.amounts) || !isRecord(value.assumptions) || value.amounts.currency !== 'INR' ||
      !isNotice(value.explanation) || !notices(value.limitations) ||
      !['sell_now_preferable', 'wait_may_be_preferable', 'inconclusive', 'forecast_unavailable', 'insufficient_inputs']
        .some((outcome) => value.outcome === outcome)) return false
  const { amounts, forecast, assumptions } = value
  if (![null, 'verified_observation', 'user_entered'].includes(amounts.current_price_basis as string | null) ||
      !decisionAmounts.every((key, i) => amounts[key] === null || (i >= 5 ? decimal(amounts[key]) : nonnegative(amounts[key])))) return false
  if ((query.series_id ?? null) !== assumptions.series_id || (query.horizon_days ?? null) !== assumptions.horizon_days ||
      (forecast !== null && (!isForecast(forecast) || !query.series_id || !query.horizon_days ||
        !matchesForecast(forecast, { series_id: query.series_id, horizon_days: query.horizon_days })))) return false
  const available = isForecast(forecast) && forecast.status === 'available'
  if (amounts.current_price_basis === 'verified_observation' && !available) return false
  if ((value.outcome === 'sell_now_preferable' || value.outcome === 'wait_may_be_preferable') &&
      (!available || forecast.interval.status !== 'available' || amounts.current_price_basis !== 'verified_observation' ||
        amounts.downside_net_difference_inr === null || amounts.upside_net_difference_inr === null)) return false
  return available || decisionAmounts.slice(4).every((key) => amounts[key] === null)
}

function matchesForecast(value: MarketForecast, query: ForecastQuery) {
  return value.horizon_days === query.horizon_days &&
    (value.status === 'available' ? value.series.series_id : value.series_id) === query.series_id
}

const base = '/api/v1/market'
export function getMarketForecastStatus(options?: ReadOptions) {
  return requestJson(base + '/forecast/status', isForecastStatus, options)
}
export function getMarketForecast(query: ForecastQuery, options?: ReadOptions) {
  return requestJson(base + '/forecast', (value): value is MarketForecast =>
    isForecast(value) && matchesForecast(value, query), { ...options, query })
}
export function getMarketSeasonality(series_id: string, options?: ReadOptions) {
  return requestJson(base + '/seasonality', (value): value is MarketSeasonality =>
    isSeasonality(value) && value.series.series_id === series_id, { ...options, query: { series_id } })
}
export function calculateMarketDecision(inputs: MarketDecisionInput, options?: ReadOptions) {
  return requestJson(base + '/decision', (value): value is MarketDecision => isDecision(value, inputs),
    { ...options, method: 'POST', json: inputs })
}
