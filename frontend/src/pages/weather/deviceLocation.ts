import { isRecord } from '../../api/validators'
import { isCoordinates } from '../../api/weather'
import type { Coordinates } from '../../api/weather'

export const reverseGeocodingTimeoutMs = 5_000
const endpoint = 'https://api.bigdatacloud.net/data/reverse-geocode-client'

type DevicePlace = { locality: string | null; state: string | null; district: string | null }
export type NameLookupFailure = { kind: 'network' | 'timeout' | 'invalid' | 'no-name' } | { kind: 'http'; status: number }
type NameLookup = { place?: DevicePlace; failure?: NameLookupFailure }

function placeName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  return name && name.length <= 120 && !/[\p{Cc}\p{Bidi_Control}]/u.test(name) ? name : null
}

function indianDistrict(administrative: Record<string, unknown>[]): string | null {
  const districts = new Set<string>()
  for (const entry of administrative) {
    if (entry.adminLevel !== 5 && entry.adminLevel !== 6) continue
    const name = placeName(entry.name)
    const description = placeName(entry.description) ?? ''
    // The provider can return cities and subdivisions at these levels. Require explicit district evidence.
    if (name && !/\bsub[\s-]*district\b/iu.test(name) && (
      /^(?:administrative )?district\b/iu.test(description) || /\s+district$/iu.test(name)
    )) {
      districts.add(name)
    }
  }
  return districts.size === 1 ? [...districts][0] : null
}

function readPlace(data: unknown): NameLookup {
  if (!isRecord(data)) return { failure: { kind: 'invalid' } }
  // The provider's SDK and documentation use different source names. Some responses omit it.
  const source = data.lookupSource
  if (source != null && source !== '' && source !== 'coordinates' && source !== 'reverseGeocoding') {
    return { failure: { kind: 'invalid' } }
  }
  const { localityInfo, countryCode, principalSubdivisionCode } = data
  const administrative = isRecord(localityInfo) && Array.isArray(localityInfo.administrative)
    ? localityInfo.administrative.filter(isRecord) : []
  const subdivision = typeof principalSubdivisionCode === 'string'
    ? administrative.find((entry) => entry.adminLevel === 4 && entry.isoCode === principalSubdivisionCode) : undefined
  const locality = placeName(data.locality) ?? placeName(data.city)
  const state = placeName(data.principalSubdivision) ?? placeName(subdivision?.name)
  const district = countryCode === 'IN' ? indianDistrict(administrative) : null
  const place = locality || state || district ? { locality, state, district } : undefined
  return locality ? { place } : { place, failure: { kind: 'no-name' } }
}

export async function reverseGeocodeDevice(coordinates: Coordinates, signal: AbortSignal): Promise<NameLookup> {
  if (signal.aborted || !isCoordinates(coordinates)) return {}
  const url = new URL(endpoint)
  url.search = new URLSearchParams({ latitude: String(coordinates.latitude), longitude: String(coordinates.longitude), localityLanguage: 'en' }).toString()
  const request = new AbortController()
  const cancel = () => request.abort()
  signal.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, reverseGeocodingTimeoutMs)

  try {
    const response = await fetch(new Request(url, {
      signal: request.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    }))
    if (!response.ok) return { failure: { kind: 'http', status: response.status } }
    const data: unknown = await response.json()
    if (request.signal.aborted) return signal.aborted ? {} : { failure: { kind: 'timeout' } }
    return readPlace(data)
  } catch (error) {
    if (signal.aborted) return {}
    if (request.signal.aborted) return { failure: { kind: 'timeout' } }
    return { failure: { kind: error instanceof SyntaxError ? 'invalid' : 'network' } }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  }
}
