import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isRecord } from './validators'
import { isCoordinates } from './weather'
import type { Coordinates } from './weather'

type Token = () => Promise<string>
type Timestamps = { created_at: string; updated_at: string }
type Region = { state: string | null; district: string | null }
export const areaUnits = { ha: 'Hectares (ha)', acre: 'Acres', m2: 'Square metres (m²)' } as const
export const soilTypes = {
  sandy: 'Sandy', loamy: 'Loamy', clayey: 'Clayey', silty: 'Silty', alluvial: 'Alluvial',
  black: 'Black', red: 'Red', laterite: 'Laterite', other: 'Other',
} as const
export const irrigationMethods = {
  rainfed: 'Rainfed', drip: 'Drip', sprinkler: 'Sprinkler', surface: 'Surface', other: 'Other',
} as const
export const seasons = { kharif: 'Kharif', rabi: 'Rabi', zaid: 'Zaid', other: 'Other' } as const
export const languages = { en: 'English', hi: 'Hindi' } as const

export type FarmerInput = Region & {
  full_name: string
  preferred_language: keyof typeof languages
  phone: string | null
  years_farming: number | null
}

export type SoilMeasurements = {
  nitrogen_mg_kg: number | null
  phosphorus_mg_kg: number | null
  potassium_mg_kg: number | null
  ph: number | null
}

export type FarmInput = Region & {
  farm_name: string
  coordinates: Coordinates | null
  locality: string | null
  area: number
  area_unit: keyof typeof areaUnits
  soil_type: keyof typeof soilTypes | null
  soil_measurements: SoilMeasurements
  irrigation_method: keyof typeof irrigationMethods | null
  current_crops: string[]
  growing_season: keyof typeof seasons | null
}

export type FarmerProfile = FarmerInput & Timestamps
export type FarmProfile = FarmInput & Timestamps & { area_hectares: number }

const text = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const number = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const option = (value: unknown, values: object) => typeof value === 'string' && Object.hasOwn(values, value)
const nullableText = (value: unknown, max: number) => value === null || text(value, max)
const validRegion = (value: Record<string, unknown>) => nullableText(value.state, 120) && nullableText(value.district, 120)
const timestamp = (value: unknown) => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value))
const timestamps = (value: Record<string, unknown>) => timestamp(value.created_at) && timestamp(value.updated_at)

function isFarmer(value: unknown): value is FarmerProfile {
  return isRecord(value) && text(value.full_name, 100) && option(value.preferred_language, languages) &&
    validRegion(value) && nullableText(value.phone, 28) && timestamps(value) &&
    (value.years_farming === null || (Number.isInteger(value.years_farming) && number(value.years_farming, 0, 100)))
}

function isSoil(value: unknown) {
  if (!isRecord(value)) return false
  return (value.ph === null || number(value.ph, 0, 14)) &&
    [value.nitrogen_mg_kg, value.phosphorus_mg_kg, value.potassium_mg_kg].every((entry) => entry === null || number(entry, 0, 1_000_000))
}

function isFarm(value: unknown): value is FarmProfile {
  return isRecord(value) && text(value.farm_name, 100) && validRegion(value) && nullableText(value.locality, 120) &&
    (value.coordinates === null || isCoordinates(value.coordinates)) && timestamps(value) &&
    number(value.area, Number.MIN_VALUE, 1_000_000_000) && option(value.area_unit, areaUnits) &&
    number(value.area_hectares, 0, 1_000_000_000) &&
    (value.soil_type === null || option(value.soil_type, soilTypes)) && isSoil(value.soil_measurements) &&
    (value.irrigation_method === null || option(value.irrigation_method, irrigationMethods)) &&
    (value.growing_season === null || option(value.growing_season, seasons)) &&
    Array.isArray(value.current_crops) && value.current_crops.length <= 12 && value.current_crops.every((crop) => text(crop, 50))
}

export function getFarmer(getIdToken: Token, options: ReadOptions = {}) {
  return requestJson('/api/v1/profile', (value): value is FarmerProfile | null => value === null || isFarmer(value), { ...options, getIdToken })
}

export function saveFarmer(draft: FarmerInput, getIdToken: Token, options: ReadOptions = {}) {
  return requestJson('/api/v1/profile', isFarmer, { ...options, getIdToken, method: 'PUT', json: draft })
}

export function getFarm(getIdToken: Token, options: ReadOptions = {}) {
  return requestJson('/api/v1/farm', (value): value is FarmProfile | null => value === null || isFarm(value), { ...options, getIdToken })
}

export function saveFarm(draft: FarmInput, getIdToken: Token, options: ReadOptions = {}) {
  return requestJson('/api/v1/farm', isFarm, { ...options, getIdToken, method: 'PUT', json: draft })
}

export async function deleteFarm(getIdToken: Token, options: ReadOptions = {}): Promise<void> {
  await requestJson('/api/v1/farm', (value): value is { deleted: true } => isRecord(value) && value.deleted === true,
    { ...options, getIdToken, method: 'DELETE' })
}
