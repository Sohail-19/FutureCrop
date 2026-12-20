import { createContext, useContext, useEffect, useMemo } from 'react'
import { isRecord } from '../../api/validators'
import { isCoordinates } from '../../api/weather'
import type { Coordinates, LocationSearch } from '../../api/weather'
import type { SelectedLocation } from './LocationSelector'
import type { WeatherFarmRequest } from './SavedFarmLocation'
import { savedFarmLocation } from './locationPresentation'
import type { createSelectedWeatherReads } from './useSelectedWeatherRead'

export const weatherLocationSessionKey = 'futurecrop.weather-location.v1'

type LocationChoice = { kind: 'farm' }
  | { kind: 'device' | 'manual'; coordinates: Coordinates }
  | { kind: 'search'; coordinates: Coordinates; label: string; context?: string }

export type WeatherLocationEntry = { owner: string | null; choice: LocationChoice }

const searchAttribution: LocationSearch['attribution'] = {
  name: 'Open-Meteo', url: 'https://open-meteo.com/', license: 'CC BY 4.0',
  license_url: 'https://creativecommons.org/licenses/by/4.0/', changes: 'Selected and normalized by FutureCrop.',
  data_source: 'GeoNames', data_source_url: 'https://www.geonames.org/',
}

function text(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit && !/\p{Cc}/u.test(value)
}

function parseChoice(value: unknown): LocationChoice | undefined {
  if (!isRecord(value)) return
  if (value.kind === 'farm') return { kind: 'farm' }
  if (!isCoordinates(value.coordinates)) return
  const { latitude, longitude } = value.coordinates
  const coordinates = { latitude, longitude }
  if (value.kind === 'device' || value.kind === 'manual') return { kind: value.kind, coordinates }
  if (value.kind === 'search' && text(value.label, 200) && (value.context === undefined || text(value.context, 900))) {
    return { kind: 'search', coordinates, label: value.label, context: value.context }
  }
}

export function readWeatherLocation(): WeatherLocationEntry | undefined {
  try {
    const stored = window.sessionStorage.getItem(weatherLocationSessionKey)
    if (!stored || stored.length > 4096) return
    const value: unknown = JSON.parse(stored)
    if (!isRecord(value) || (value.owner !== null && !text(value.owner, 128))) return
    const choice = parseChoice(value.choice)
    if (choice && (choice.kind !== 'farm' || value.owner !== null)) return { owner: value.owner, choice }
  } catch {
    // Storage can be blocked or cleared by the browser.
  }
}

export function writeWeatherLocation(entry?: WeatherLocationEntry) {
  try {
    if (entry) window.sessionStorage.setItem(weatherLocationSessionKey, JSON.stringify({ owner: entry.owner, choice: entry.choice }))
    else window.sessionStorage.removeItem(weatherLocationSessionKey)
  } catch {
    // The current page session can still use its in-memory selection.
  }
}

export function makeLocationChoice(location: SelectedLocation): LocationChoice | undefined {
  const kind = location.labelKey === 'device_location' || location.labelKey === 'last_device_location' || location.deviceName ? 'device' :
    location.labelKey === 'manual_location' ? 'manual' : 'search'
  return parseChoice({ kind, coordinates: location, label: location.label, context: location.context || undefined })
}

export function restoreLocation(choice: LocationChoice): SelectedLocation | undefined {
  if (choice.kind === 'farm') return
  const { coordinates } = choice
  if (choice.kind === 'search') return { ...coordinates, label: choice.label, context: choice.context, attribution: searchAttribution }
  if (choice.kind === 'device') return { ...coordinates, label: 'Last device location', labelKey: 'last_device_location' }
  return { ...coordinates, label: 'Selected coordinates', labelKey: 'manual_location',
    context: coordinates.latitude + '°, ' + coordinates.longitude + '°' }
}

export const WeatherLocationContext = createContext<{
  ready: boolean
  choice?: LocationChoice
  location?: SelectedLocation
  reads?: ReturnType<typeof createSelectedWeatherReads>
  select: (location: SelectedLocation) => void
  selectFarm: () => void
  clear: () => void
  clearFarm: () => void
} | null>(null)

export function useWeatherLocationSession() {
  const session = useContext(WeatherLocationContext)
  if (!session) throw new Error('Weather location requires WeatherLocationProvider.')
  return session
}

export function useSelectedWeatherReads() {
  const { reads } = useWeatherLocationSession()
  if (!reads) throw new Error('Weather readings require an active location selection.')
  return reads
}

// Undefined means the farm lookup has no definitive result yet. A missing or invalid farm clears the reference.
export function useResolvedWeatherLocation(request?: WeatherFarmRequest) {
  const { ready, choice, location, select, selectFarm, clear, clearFarm } = useWeatherLocationSession()
  const selectedFarm = choice?.kind === 'farm'
  const state = request?.state
  const invalid = state?.status === 'error' && (state.error.kind === 'invalid_response' || state.error.status === 404)
  const farm = state?.status === 'success' ? state.data : invalid ? null : undefined
  const saved = useMemo(() => farm === undefined ? undefined : savedFarmLocation(farm), [farm])
  useEffect(() => { if (selectedFarm && saved === null) clearFarm() }, [clearFarm, saved, selectedFarm])
  return { ready, saved, selectedFarm, location: (selectedFarm ? saved : location) ?? null, select, selectFarm, clear }
}
