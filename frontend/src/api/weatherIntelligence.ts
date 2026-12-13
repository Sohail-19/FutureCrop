import type { Translated } from '../i18n/translated'
import { advisoryCategories, isAdvisory } from './advisories'
import type { Advisory } from './advisories'
import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isRecord } from './validators'
import { isCacheFreshness, isCoordinates, isForecastAttribution, isWeatherTimestamp, isWeatherTimezone } from './weather'
import type { Coordinates, WeatherForecast } from './weather'

export const hazardIds = ['heavy_precipitation', 'strong_wind', 'thunderstorms', 'high_temperature', 'low_temperature'] as const
type Hazard = typeof hazardIds[number]
export type IntelligenceQuery = { activity: Advisory['category']; crop?: string; stage?: string }
export type CropOption = Translated & { id: string; label: string; stages: (Translated & { id: string; label: string })[] }
type TimedAdvisory = Advisory & { rank: number; duration_hours: number; period: NonNullable<Advisory['period']> }
const units = ['mm', '%', '°C', 'km/h', 'h', 'WMO', 'm³/m³'] as const
const cropStatuses = ['stage_guidance', 'general_weather', 'insufficient_data'] as const
const diseaseStatuses = ['conditions_conducive', 'screen_not_met', 'insufficient_data'] as const

export type WeatherExplanation = Translated & {
  title: string
  recommendation: string
  explanation: string
  period: Advisory['period']
  evidence: (Translated & { label: string; value: number; unit: typeof units[number] })[]
  limitations: string[]
  missing_inputs: string[]
  rule_id: string
  rule_version: 1
  sources: (Translated & { title: string; url: string })[]
}

export type WeatherIntelligence = Pick<WeatherForecast, 'requested_coordinates' | 'timezone' | 'provider' | 'retrieved_at' | 'cache'> & {
  evaluated_at: string
  forecast_hours: number
  planner: { activity: Advisory['category']; duration_hours: number; assessed_windows: number; incomplete_windows: number; windows: TimedAdvisory[] }
  crop_catalog: CropOption[]
  crop_guidance: WeatherExplanation & { crop: string | null; stage: string | null; status: typeof cropStatuses[number] }
  disease_indicators: (WeatherExplanation & { crop: 'potato'; disease: 'late_blight'; status: typeof diseaseStatuses[number] })[]
  hazards: (WeatherExplanation & { hazard: Hazard; status: 'forecast_indicator'; period: NonNullable<Advisory['period']> })[]
  incomplete_hazards: Hazard[]
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 700
const slug = (value: unknown): value is string => typeof value === 'string' && value.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
const hazard = (value: unknown): value is Hazard => hazardIds.some((id) => id === value)

function option(value: unknown): value is { id: string; label: string } {
  return isRecord(value) && slug(value.id) && text(value.label)
}

function catalog(value: unknown) {
  return Array.isArray(value) && value.length > 0 && value.length <= 20 && value.every((crop) => {
    if (!isRecord(crop)) return false
    const { stages } = crop
    return option(crop) && Array.isArray(stages) && stages.length > 0 && stages.every(option) &&
      new Set(stages.map((stage) => stage.id)).size === stages.length
  })
    && new Set(value.map((crop) => crop.id)).size === value.length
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

function explanation(value: unknown, evaluatedAt: number): value is Record<string, unknown> & WeatherExplanation {
  return isRecord(value) && text(value.title) && text(value.recommendation) && text(value.explanation) &&
    text(value.rule_id) && value.rule_version === 1 &&
    Array.isArray(value.limitations) && value.limitations.length > 0 && value.limitations.every(text) &&
    Array.isArray(value.missing_inputs) && value.missing_inputs.every(text) &&
    Array.isArray(value.sources) && value.sources.length > 0 && value.sources.every(source) &&
    Array.isArray(value.evidence) && value.evidence.every((row) => isRecord(row) && text(row.label) &&
      typeof row.value === 'number' && Number.isFinite(row.value) && units.some((unit) => row.unit === unit)) &&
    (value.period === null || (isRecord(value.period) && isWeatherTimestamp(value.period.start) && isWeatherTimestamp(value.period.end) &&
      Date.parse(value.period.start) >= evaluatedAt && Date.parse(value.period.end) > Date.parse(value.period.start)))
}

function isIntelligence(value: unknown, query: IntelligenceQuery): value is WeatherIntelligence {
  if (!isRecord(value) || !isCoordinates(value.requested_coordinates) || !isWeatherTimezone(value.timezone) ||
      !isForecastAttribution(value.provider) || !isWeatherTimestamp(value.retrieved_at) || !isWeatherTimestamp(value.evaluated_at) ||
      !isCacheFreshness(value.cache) || !integer(value.forecast_hours, 0, 48) || !catalog(value.crop_catalog)) return false
  const evaluatedAt = Date.parse(value.evaluated_at)
  const { planner, crop_guidance: crop, disease_indicators: diseases, hazards, incomplete_hazards: incomplete } = value
  if (Date.parse(value.retrieved_at) > evaluatedAt || !isRecord(planner) || planner.activity !== query.activity ||
      !advisoryCategories.some((activity) => activity === planner.activity) || !integer(planner.duration_hours, 1, 48) ||
      !integer(planner.assessed_windows, 0, 48) || !integer(planner.incomplete_windows, 0, planner.assessed_windows) ||
      !Array.isArray(planner.windows) || planner.windows.length > Math.min(8, planner.assessed_windows)) return false
  const duration = planner.duration_hours
  return planner.windows.every((item, index) => isRecord(item) && item.rank === index + 1 && item.duration_hours === duration &&
    isAdvisory(item, evaluatedAt) && item.category === query.activity && item.period !== null &&
    Date.parse(item.period.end) - Date.parse(item.period.start) === duration * 3_600_000) &&
    explanation(crop, evaluatedAt) && crop.crop === (query.crop ?? null) && crop.stage === (query.stage ?? null) &&
    cropStatuses.some((status) => status === crop.status) &&
    Array.isArray(diseases) && diseases.length === (query.crop === 'potato' ? 1 : 0) &&
    diseases.every((item) => explanation(item, evaluatedAt) && item.crop === 'potato' && item.disease === 'late_blight' &&
      diseaseStatuses.some((status) => status === item.status)) &&
    Array.isArray(hazards) && hazards.every((item) => explanation(item, evaluatedAt) && item.period !== null &&
      item.status === 'forecast_indicator' && hazard(item.hazard)) &&
    Array.isArray(incomplete) && incomplete.every(hazard)
}

export function getWeatherIntelligence(coordinates: Coordinates, selection: IntelligenceQuery, options?: ReadOptions) {
  return requestJson('/api/v1/weather/intelligence',
    (value): value is WeatherIntelligence => isIntelligence(value, selection) &&
      value.requested_coordinates.latitude === coordinates.latitude && value.requested_coordinates.longitude === coordinates.longitude,
    { ...options, query: { latitude: coordinates.latitude, longitude: coordinates.longitude, ...selection } })
}
