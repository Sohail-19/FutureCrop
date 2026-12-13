import type { Translated } from '../i18n/translated'
import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isRecord } from './validators'
import { isCacheFreshness, isCoordinates, isForecastAttribution, isWeatherTimestamp, isWeatherTimezone } from './weather'
import type { Coordinates, WeatherForecast } from './weather'

export const advisoryCategories = ['irrigation', 'sowing', 'harvesting', 'pesticide_spraying', 'fertilizer'] as const
const statuses = ['potentially_favorable', 'caution', 'unfavorable', 'insufficient_data'] as const
const metricUnits = {
  rain_total: 'mm', rain_peak: 'mm', rain_probability_peak: '%',
  air_temperature_min: '°C', air_temperature_max: '°C', soil_temperature_min: '°C', soil_temperature_max: '°C',
  soil_moisture_min: 'm³/m³', reference_et0_total: 'mm', humidity_min: '%', humidity_max: '%',
  wind_min: 'km/h', wind_max: 'km/h', gust_max: 'km/h',
} as const

export type AdvisoryMetric = keyof typeof metricUnits
export type Advisory = Translated & {
  category: typeof advisoryCategories[number]
  status: typeof statuses[number]
  recommendation: string
  explanation: string
  period: { start: string; end: string } | null
  evidence: { metric: AdvisoryMetric; value: number; unit: typeof metricUnits[AdvisoryMetric]; soil_estimate: boolean }[]
  missing_weather: AdvisoryMetric[]
  limitations: string[]
  rule_id: string
  rule_version: number
  sources: (Translated & { title: string; url: string })[]
  matched_screening_thresholds: { metric: AdvisoryMetric; comparison: 'gt' | 'gte' | 'lte'; value: number }[]
}

export type WeatherAdvisories = Pick<WeatherForecast, 'requested_coordinates' | 'timezone' | 'provider' | 'retrieved_at' | 'cache'> & {
  evaluated_at: string
  advisories: Advisory[]
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 600
}

function metric(value: unknown): value is AdvisoryMetric {
  return typeof value === 'string' && Object.hasOwn(metricUnits, value)
}

function quantity(value: unknown, key: AdvisoryMetric): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  const unit = metricUnits[key]
  if (unit === '°C') return true
  const max = unit === '%' ? 100 : unit === 'm³/m³' ? 1 : Infinity
  return value >= 0 && value <= max
}

function evidence(value: unknown): value is Advisory['evidence'][number] {
  return isRecord(value) && metric(value.metric) && quantity(value.value, value.metric) &&
    value.unit === metricUnits[value.metric] && value.soil_estimate === value.metric.startsWith('soil_')
}

function source(value: unknown) {
  if (!isRecord(value) || !text(value.title) || !text(value.url)) return false
  try {
    const url = new URL(value.url)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

export function isAdvisory(value: unknown, evaluatedAt: number): value is Advisory {
  if (!isRecord(value) || !advisoryCategories.some((entry) => entry === value.category) ||
    !statuses.some((status) => status === value.status) || !text(value.recommendation) || !text(value.explanation) ||
    value.rule_id !== `weather.${value.category}` || typeof value.rule_version !== 'number' ||
    !Number.isSafeInteger(value.rule_version) || value.rule_version < 1) return false

  const { period, evidence: readings, limitations, missing_weather: missing, sources, matched_screening_thresholds: thresholds } = value
  if (!Array.isArray(readings) || !readings.every(evidence) ||
    new Set(readings.map(({ metric }) => metric)).size !== readings.length ||
    !Array.isArray(missing) || !missing.every(metric) || missing.some((key) => readings.some((item) => item.metric === key)) ||
    !Array.isArray(limitations) || !limitations.length || !limitations.every(text) ||
    !Array.isArray(sources) || !sources.length || !sources.every(source) ||
    !Array.isArray(thresholds) || !thresholds.every((item) => isRecord(item) && metric(item.metric) && quantity(item.value, item.metric) &&
      ['gt', 'gte', 'lte'].some((comparison) => comparison === item.comparison) && readings.some(({ metric }) => metric === item.metric))) return false

  if (period === null) return value.status === 'insufficient_data' && readings.length === 0
  return isRecord(period) && isWeatherTimestamp(period.start) && isWeatherTimestamp(period.end) &&
    Date.parse(period.start) >= evaluatedAt && Date.parse(period.start) < Date.parse(period.end)
}

function isWeatherAdvisories(value: unknown): value is WeatherAdvisories {
  if (!isRecord(value) || !isCoordinates(value.requested_coordinates) || !isWeatherTimezone(value.timezone) ||
    !isForecastAttribution(value.provider) || !isWeatherTimestamp(value.retrieved_at) ||
    !isWeatherTimestamp(value.evaluated_at) || !isCacheFreshness(value.cache)) return false

  const evaluatedAt = Date.parse(value.evaluated_at)
  const { advisories } = value
  return Date.parse(value.retrieved_at) <= evaluatedAt && Array.isArray(advisories) && advisories.length === advisoryCategories.length &&
    advisories.every((entry, index) => isAdvisory(entry, evaluatedAt) && entry.category === advisoryCategories[index])
}

export function getWeatherAdvisories({ latitude, longitude }: Coordinates, options?: ReadOptions) {
  return requestJson('/api/v1/weather/advisories', (value): value is WeatherAdvisories => isWeatherAdvisories(value) &&
    value.requested_coordinates.latitude === latitude && value.requested_coordinates.longitude === longitude,
  { ...options, query: { latitude, longitude } })
}
