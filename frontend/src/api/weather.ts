import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isRecord } from './validators'

export type Coordinates = { latitude: number; longitude: number }

type Attribution = {
  name: 'Open-Meteo'
  url: 'https://open-meteo.com/'
  license: 'CC BY 4.0'
  license_url: 'https://creativecommons.org/licenses/by/4.0/'
  changes: string
}

export type WeatherLocation = Coordinates & {
  id: number
  name: string
  admin1: string | null
  admin2: string | null
  admin3: string | null
  admin4: string | null
  country: string | null
  country_code: 'IN'
  timezone: string | null
}

export type LocationSearch = {
  results: WeatherLocation[]
  attribution: Attribution & { data_source: 'GeoNames'; data_source_url: 'https://www.geonames.org/' }
}

type Conditions = {
  time: string
  temperature_c: number | null
  relative_humidity_percent: number | null
  precipitation_mm: number | null
  weather_code: number | null
  wind_speed_kmh: number | null
  wind_direction_degrees: number | null
  wind_gusts_kmh: number | null
}

export type CurrentConditions = Conditions & {
  interval_seconds: number
  apparent_temperature_c: number | null
  is_day: boolean | null
}

export type HourlyConditions = Conditions & {
  apparent_temperature_c?: number | null
  precipitation_probability_percent: number | null
  soil_temperature_0cm_c: number | null
  soil_moisture_0_to_1cm_m3_m3: number | null
  reference_et0_mm: number | null
}

export type DailyConditions = {
  date: string
  temperature_min_c: number | null
  temperature_max_c: number | null
  precipitation_total_mm: number | null
  precipitation_probability_max_percent: number | null
  wind_speed_max_kmh: number | null
  wind_gusts_max_kmh: number | null
  wind_direction_dominant_degrees: number | null
  weather_code: number | null
  sunrise: string | null
  sunset: string | null
  reference_et0_mm: number | null
}

export type WeatherForecast = {
  requested_coordinates: Coordinates
  grid_coordinates: Coordinates | null
  timezone: string
  daily_utc_offset_seconds: number
  provider: Attribution
  retrieved_at: string
  model_updated_at: string | null
  validity: { hourly_start: string; hourly_end: string; daily_start: string; daily_end: string }
  cache: { hit: boolean; age_seconds: number; ttl_seconds: number; expires_at: string }
  current: CurrentConditions
  hourly: HourlyConditions[]
  daily: DailyConditions[]
}

const within = (value: unknown, min = -Infinity, max = Infinity): value is number =>
  typeof value === 'number' && Number.isFinite(value) && min <= value && value <= max
const integer = (value: unknown, min: number, max: number): value is number =>
  within(value, min, max) && Number.isSafeInteger(value)
const metric = (value: unknown, min = -Infinity, max = Infinity) => value === null || within(value, min, max)
const code = (value: unknown) => value === null || integer(value, 0, 99)
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 160
const dateOnly = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(`${value}T`)
const timestamp = (value: unknown): value is string => typeof value === 'string' && dateOnly(value.slice(0, 10)) &&
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?(Z|[+-]\d{2}:[0-5]\d)$/.test(value) && Number.isFinite(Date.parse(value))

function timezone(value: unknown): value is string {
  if (!text(value)) return false
  try {
    new Intl.DateTimeFormat('en-IN', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export function isCoordinates(value: unknown): value is Coordinates {
  return isRecord(value) && within(value.latitude, -90, 90) && within(value.longitude, -180, 180)
}

function isAttribution(value: unknown): value is Attribution {
  return isRecord(value) && value.name === 'Open-Meteo' && value.url === 'https://open-meteo.com/' &&
    value.license === 'CC BY 4.0' && value.license_url === 'https://creativecommons.org/licenses/by/4.0/' && text(value.changes)
}

function isCacheFreshness(value: unknown): value is WeatherForecast['cache'] {
  return isRecord(value) && typeof value.hit === 'boolean' && integer(value.ttl_seconds, 1, 3600) &&
    integer(value.age_seconds, 0, value.ttl_seconds) && timestamp(value.expires_at)
}

export { timestamp as isWeatherTimestamp, timezone as isWeatherTimezone, isAttribution as isForecastAttribution, isCacheFreshness }

function isLocation(value: unknown): value is WeatherLocation {
  return isRecord(value) && integer(value.id, 1, Number.MAX_SAFE_INTEGER) && text(value.name) &&
    value.country_code === 'IN' && (value.timezone === null || timezone(value.timezone)) &&
    [value.admin1, value.admin2, value.admin3, value.admin4, value.country].every((part) => part === null || text(part)) &&
    isCoordinates(value)
}

function isLocationSearch(value: unknown): value is LocationSearch {
  if (!isRecord(value) || !isRecord(value.attribution) || value.attribution.data_source !== 'GeoNames' ||
      value.attribution.data_source_url !== 'https://www.geonames.org/' || !isAttribution(value.attribution)) return false
  const { results } = value
  return Array.isArray(results) && results.length <= 10 && results.every(isLocation) &&
    new Set(results.map((location) => location.id)).size === results.length
}

function isConditions(value: Record<string, unknown>) {
  return timestamp(value.time) && metric(value.temperature_c) && metric(value.relative_humidity_percent, 0, 100) &&
    metric(value.precipitation_mm, 0) && code(value.weather_code) && metric(value.wind_speed_kmh, 0) &&
    metric(value.wind_direction_degrees, 0, 360) && metric(value.wind_gusts_kmh, 0)
}

function isCurrent(value: unknown): value is CurrentConditions {
  return isRecord(value) && isConditions(value) && integer(value.interval_seconds, 1, 3600) &&
    metric(value.apparent_temperature_c) && (value.is_day === null || typeof value.is_day === 'boolean')
}

function isHourly(value: unknown): value is HourlyConditions {
  return isRecord(value) && isConditions(value) && metric(value.precipitation_probability_percent, 0, 100) &&
    (value.apparent_temperature_c === undefined || metric(value.apparent_temperature_c)) &&
    metric(value.soil_temperature_0cm_c) && metric(value.soil_moisture_0_to_1cm_m3_m3, 0, 1) && metric(value.reference_et0_mm, 0)
}

function isDaily(value: unknown): value is DailyConditions {
  return isRecord(value) && dateOnly(value.date) && metric(value.temperature_min_c) && metric(value.temperature_max_c) &&
    metric(value.precipitation_total_mm, 0) && metric(value.precipitation_probability_max_percent, 0, 100) &&
    metric(value.wind_speed_max_kmh, 0) && metric(value.wind_gusts_max_kmh, 0) &&
    metric(value.wind_direction_dominant_degrees, 0, 360) && code(value.weather_code) &&
    (value.sunrise === null || timestamp(value.sunrise)) && (value.sunset === null || timestamp(value.sunset)) &&
    metric(value.reference_et0_mm, 0)
}

function isForecast(value: unknown): value is WeatherForecast {
  if (!isRecord(value) || !isCoordinates(value.requested_coordinates) ||
      !(value.grid_coordinates === null || isCoordinates(value.grid_coordinates)) || !timezone(value.timezone) ||
      !integer(value.daily_utc_offset_seconds, -50_400, 50_400) || !isAttribution(value.provider) ||
      !timestamp(value.retrieved_at) || !(value.model_updated_at === null || timestamp(value.model_updated_at))) return false

  const { cache, validity, current, hourly, daily } = value
  return isCacheFreshness(cache) &&
    isRecord(validity) && timestamp(validity.hourly_start) && timestamp(validity.hourly_end) &&
    timestamp(validity.daily_start) && timestamp(validity.daily_end) && isCurrent(current) &&
    Array.isArray(hourly) && hourly.length === 48 && hourly.every(isHourly) &&
    hourly[0].time === validity.hourly_start && hourly[47].time === validity.hourly_end &&
    hourly.slice(1).every((hour, index) => Date.parse(hour.time) - Date.parse(hourly[index].time) === 3_600_000) &&
    Array.isArray(daily) && daily.length === 7 && daily.every(isDaily) &&
    daily[0].date === validity.daily_start.slice(0, 10) && Date.parse(validity.daily_end) - Date.parse(validity.daily_start) === 604_800_000 &&
    daily.slice(1).every((day, index) => Date.parse(day.date) - Date.parse(daily[index].date) === 86_400_000)
}

export function searchWeatherLocations(query: string, options?: ReadOptions) {
  return requestJson('/api/v1/weather/locations', isLocationSearch, { ...options, query: { q: query } })
}

export function getWeatherForecast({ latitude, longitude }: Coordinates, options?: ReadOptions) {
  return requestJson('/api/v1/weather/forecast', (value): value is WeatherForecast => isForecast(value) &&
    value.requested_coordinates.latitude === latitude && value.requested_coordinates.longitude === longitude,
  { ...options, query: { latitude, longitude } })
}
