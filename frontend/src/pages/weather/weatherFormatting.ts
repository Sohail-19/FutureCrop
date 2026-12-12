import type { IconName } from '../../components/Icon'
import type { WeatherLocation } from '../../api/weather'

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
  if (code === null) return { label: 'Conditions unavailable', icon: 'info' } as const
  const [label, icon] = conditions[code] ?? ['Unknown conditions', 'info']
  return { label, icon: code <= 2 && isDay === false ? 'moon' as const : icon }
}

const compass = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
const decimal = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 })

export function formatDirection(degrees: number | null) {
  return degrees === null ? 'Unavailable' : compass[Math.round(degrees / 22.5) % compass.length]
}

export function formatMetric(value: number | null, unit: '°C' | '%' | 'mm' | 'km/h') {
  if (value === null) return 'Unavailable'
  return `${decimal.format(value)}${unit === '%' ? '%' : ` ${unit}`}`
}

export function formatProbability(value: number | null) {
  return formatMetric(value, '%')
}

export function forecastTimes(timeZone: string) {
  const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true })
  const dateTime = new Intl.DateTimeFormat('en-IN', {
    timeZone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short',
  })
  const dayStyle = { weekday: 'short', day: 'numeric', month: 'short' } as const
  const day = new Intl.DateTimeFormat('en-IN', { ...dayStyle, timeZone: 'UTC' })
  const localDay = new Intl.DateTimeFormat('en-IN', { ...dayStyle, timeZone })
  return {
    hour: (instant: string) => time.format(new Date(instant)),
    instant: (instant: string) => dateTime.format(new Date(instant)),
    // Daily strings are provider calendar dates. Interpreting them as instants would shift some days.
    day: (date: string) => day.format(new Date(`${date}T00:00:00Z`)),
    hourlyDay: (instant: string) => localDay.format(new Date(instant)),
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
