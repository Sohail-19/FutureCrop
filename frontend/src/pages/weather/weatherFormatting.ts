import { i18n } from '../../i18n'
import type { IconName } from '../../components/Icon'
import type { Advisory } from '../../api/advisories'
import type { FarmProfile } from '../../api/profiles'
import type { WeatherLocation } from '../../api/weather'
import type { SelectedLocation } from './LocationSelector'

export const advisoryActivities = {
  irrigation: ['Irrigation', 'rain'], sowing: ['Sowing', 'crop'], harvesting: ['Harvesting', 'calendar'],
  pesticide_spraying: ['Pesticide spraying', 'wind'], fertilizer: ['Fertilizer application', 'soil'],
} as const satisfies Record<Advisory['category'], readonly [string, IconName]>

export const advisoryStatusDisplay = {
  potentially_favorable: ['Potentially favorable', 'success'],
  caution: ['Caution', 'warning'],
  unfavorable: ['Unfavorable', 'error'],
  insufficient_data: ['Insufficient data', 'neutral'],
} as const

const conditions: Partial<Record<number, readonly [string, IconName]>> = {
  0: ['Clear sky', 'sun'], 1: ['Mainly clear', 'weather'], 2: ['Partly cloudy', 'weather'], 3: ['Overcast', 'cloud'],
  45: ['Fog', 'fog'], 48: ['Depositing rime fog', 'fog'],
  51: ['Light drizzle', 'rain'], 53: ['Moderate drizzle', 'rain'], 55: ['Dense drizzle', 'rain'],
  56: ['Light freezing drizzle', 'rain'], 57: ['Dense freezing drizzle', 'rain'],
  61: ['Slight rain', 'rain'], 63: ['Moderate rain', 'rain'], 65: ['Heavy rain', 'rain'],
  66: ['Light freezing rain', 'rain'], 67: ['Heavy freezing rain', 'rain'],
  71: ['Slight snowfall', 'snow'], 73: ['Moderate snowfall', 'snow'], 75: ['Heavy snowfall', 'snow'], 77: ['Snow grains', 'snow'],
  80: ['Slight rain showers', 'rain'], 81: ['Moderate rain showers', 'rain'], 82: ['Violent rain showers', 'rain'],
  85: ['Slight snow showers', 'snow'], 86: ['Heavy snow showers', 'snow'],
  95: ['Thunderstorm', 'thunder'], 96: ['Thunderstorm with slight hail', 'thunder'],
  97: ['Heavy thunderstorm', 'thunder'], 99: ['Thunderstorm with heavy hail', 'thunder'],
}

export function describeWeather(code: number | null, isDay?: boolean | null) {
  if (code === null) return { label: weatherText('conditions_unavailable'), icon: 'info' } as const
  const [label, icon] = conditions[code] ?? ['Unknown conditions', 'info']
  return { label: weatherText('condition_' + code, label === 'Unknown conditions' ? weatherText('unknown_conditions') : label), icon: code <= 2 && isDay === false ? 'moon' as const : icon }
}

const compass = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
const formats = {
  en: [new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }), new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })],
  hi: [new Intl.NumberFormat('hi-IN', { maximumFractionDigits: 1 }), new Intl.NumberFormat('hi-IN', { maximumFractionDigits: 3 })],
}
export const weatherText = (key: string, defaultValue?: string) => i18n.t(key, { ns: 'weather', defaultValue })
const locale = () => i18n.resolvedLanguage === 'hi' ? 'hi-IN' : 'en-IN'
export const weatherNumber = (value: number, detailed = false) =>
  formats[i18n.resolvedLanguage === 'hi' ? 'hi' : 'en'][detailed ? 1 : 0].format(value)

export function formatDirection(degrees: number | null) {
  return degrees === null ? weatherText('unavailable') : weatherText('bearing_' + compass[Math.round(degrees / 22.5) % compass.length])
}

export type WeatherUnit = '°C' | '%' | 'mm' | 'km/h' | 'm³/m³'

export function formatMetric(value: number | null, unit: WeatherUnit, precision: 'standard' | 'detailed' = 'standard') {
  if (value === null) return weatherText('unavailable')
  const number = weatherNumber(value, precision === 'detailed' || unit === 'm³/m³' || (unit === 'mm' && value > 0 && value < 1))
  return `${number}${unit === '%' ? '%' : ` ${unit}`}`
}

export function formatWindFrom(degrees: number | null) {
  return degrees === null ? weatherText('unavailable') : `${formatDirection(degrees)} · ${weatherNumber(degrees)}°`
}

export function completeTotal(values: (number | null)[]) {
  if (!values.length || values.some((value) => value === null)) return null
  return values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
}

export function formatProbability(value: number | null) {
  return formatMetric(value, '%')
}

export function forecastTimes(timeZone: string, languageLocale = locale()) {
  const time = new Intl.DateTimeFormat(languageLocale, { timeZone, hour: 'numeric', minute: '2-digit', hour12: true })
  const dateTime = new Intl.DateTimeFormat(languageLocale, {
    timeZone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short',
  })
  const dayStyle = { weekday: 'short', day: 'numeric', month: 'short' } as const
  const day = new Intl.DateTimeFormat(languageLocale, { ...dayStyle, timeZone: 'UTC' })
  const shortDay = new Intl.DateTimeFormat(languageLocale, { weekday: 'short', timeZone: 'UTC' })
  const providerDate = (date: string) => new Date(date + 'T00:00:00Z')
  return {
    hour: (instant: string) => time.format(new Date(instant)),
    instant: (instant: string) => dateTime.format(new Date(instant)),
    // Daily strings are provider calendar dates. Interpreting them as instants would shift some days.
    day: (date: string) => day.format(providerDate(date)),
    shortDay: (date: string) => shortDay.format(providerDate(date)),
    localDate: (instant: Date) => {
      const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      const parts = formatter.formatToParts(instant)
      return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type)?.value).join('-')
    },
  }
}

export function locationContext(location: WeatherLocation) {
  const names = new Set([location.name.toLowerCase()])
  return [location.admin4, location.admin3, location.admin2, location.admin1, location.country].filter((name) => {
    if (!name || names.has(name.toLowerCase())) return false
    names.add(name.toLowerCase())
    return true
  }).join(', ')
}

export function locationDisplay(location: { label: string; labelKey?: string }) {
  return location.labelKey ? weatherText(location.labelKey, location.label) : location.label
}

export function uniquePlaceParts(...parts: (string | null | undefined)[]) {
  const seen = new Set<string>()
  return parts.filter((part): part is string => {
    const key = part?.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function savedFarmLocation(farm: FarmProfile | null): SelectedLocation | null {
  return farm?.coordinates ? {
    ...farm.coordinates,
    label: farm.locality ?? farm.farm_name,
    context: uniquePlaceParts(farm.locality ?? farm.farm_name, farm.district, farm.state).slice(1).join(', '),
  } : null
}
