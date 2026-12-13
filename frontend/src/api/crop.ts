import { requestJson } from './client'
import type { ReadOptions } from './client'
import { seasons, soilTypes } from './profiles'
import { isRecord } from './validators'
import type { Translated } from '../i18n/localizedText'

export const cropIds = ['rice', 'wheat', 'maize', 'mustard', 'potato', 'cotton', 'sugarcane'] as const
export const extraTextures = ['sandy_loam', 'clay_loam', 'silt_loam', 'silty_clay_loam'] as const
export const factorNames = ['location', 'season', 'planting_month', 'soil_ph', 'soil_type', 'well_drained', 'air_temperature_c', 'rainfall_mm'] as const
export const blockerIds = ['data_provenance_and_rights', 'feature_measurement_definitions', 'representative_crop_coverage', 'independent_field_validation'] as const
export const sources = ['manual', 'farm_profile', 'laboratory_test', 'field_observation', 'weather_forecast', 'weather_grid', 'historical_climate'] as const
const factorStatuses = ['within_reference', 'outside_reference', 'missing_input', 'incompatible_input', 'not_assessed', 'reference_only'] as const

export type CropId = typeof cropIds[number]
export type CropFactorName = typeof factorNames[number]
export type CropSoil = keyof typeof soilTypes | typeof extraTextures[number]
type Source = typeof sources[number]
type Reading<T> = { value: T; source: Source }

export type CropSite = {
  location?: { state: string; zone?: 'plains' | 'hills'; source: Source }
  season?: Reading<keyof typeof seasons>
  planting_month?: Reading<number>
  soil_ph?: Reading<number> & { laboratory_confirmed?: boolean }
  soil_type?: Reading<CropSoil>
  well_drained?: Reading<boolean>
  air_temperature_c?: Reading<number> & {
    period: 'daily_mean' | 'instantaneous' | 'daily_minimum' | 'daily_maximum'
    crop_stage: 'vegetative' | 'establishment' | 'reproductive' | 'maturity' | 'unknown'
  }
  rainfall_mm?: Reading<number> & { period: 'hour' | 'day' | 'seven_day_forecast' | 'growing_season' | 'year' }
}
export type SuitabilityRequest = { site: CropSite; crops?: CropId[] }
export type Reference = { title: string; url: string }
export type CropReference = Translated & {
  crop: CropId; region: string; season: string; planting_months: number[] | null; growing_season: keyof typeof seasons | null
  temperature: string; vegetative_daily_mean_c: [number, number] | null; soils: string; soil_types: CropSoil[]
  ph_range: [number, number] | null; drainage: boolean | null; water: string; limitation: string; sources: Reference[]
}
export type CropCatalog = { reference_version: string; crops: CropReference[] }
export type CropFactor = Translated & {
  name: CropFactorName; status: typeof factorStatuses[number]; reason: string
  source: Source | null; input_value: string | number | boolean | null; weight: number
}
export type CropAssessment = Translated & {
  crop: CropId; status: 'scored' | 'insufficient_information' | 'outside_reference_scope'; score: number | null
  factors: CropFactor[]; matched_conditions: CropFactorName[]; unmatched_conditions: CropFactorName[]; missing_inputs: CropFactorName[]
  coverage: {
    applicable_factors: CropFactorName[]; evaluated_factors: CropFactorName[]
    applicable_weight: number; evaluated_weight: number; matched_weight: number
  }
  sources: Reference[]; limitations: string[]
}
export type SuitabilityResponse = {
  reference_version: string; assessments: CropAssessment[]
  ranked_matches: { crop: CropId; score: number }[]
  ranking_status: 'ranked' | 'insufficient_comparable_evidence' | 'different_evidence_coverage'
}
export type CropModelStatus = {
  prediction_available: false; production_eligible: false; educational_benchmark: 'offline_only'
  blockers: typeof blockerIds[number][]
}

export const member = <T extends string>(options: readonly T[], value: unknown): value is T => options.some((option) => option === value)
export const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 1000
export const number = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const integer = (value: unknown, min: number, max: number): value is number => number(value, min, max) && Number.isInteger(value)
const score = (value: unknown) => number(value, 0, 100)
const unique = (items: unknown[]) => new Set(items).size === items.length
const isCrop = (value: unknown): value is CropId => member(cropIds, value)
const isSoil = (value: unknown): value is CropSoil => member(extraTextures, value) || (typeof value === 'string' && Object.hasOwn(soilTypes, value))

export function validTranslations(value: unknown) {
  return value === undefined || (isRecord(value) && Object.values(value).every((parts) => Array.isArray(parts) &&
    parts.length > 0 && parts.length <= 5 && parts.every((part) => isRecord(part) &&
      typeof part.key === 'string' && /^[a-z][a-z0-9_]{0,100}$/.test(part.key) && isRecord(part.params) &&
      Object.values(part.params).every((param) => text(param) || (typeof param === 'number' && Number.isFinite(param))))))
}
export function validReferences(value: unknown) {
  return Array.isArray(value) && value.length > 0 && value.length <= 12 && value.every((item) => {
    if (!isRecord(item) || !text(item.title) || !text(item.url)) return false
    try {
      const url = new URL(item.url)
      return url.protocol === 'https:' && !url.username && !url.password
    } catch {
      return false
    }
  })
}
function range(value: unknown, min: number, max: number) {
  return value === null || (Array.isArray(value) && value.length === 2 &&
    number(value[0], min, max) && number(value[1], min, max) && value[0] <= value[1])
}
function reference(value: unknown): value is CropReference {
  return isRecord(value) && isCrop(value.crop) && ['region', 'season', 'temperature', 'soils', 'water', 'limitation'].every((key) => text(value[key])) &&
    (value.planting_months === null || (Array.isArray(value.planting_months) && value.planting_months.length > 0 &&
      unique(value.planting_months) && value.planting_months.every((month) => integer(month, 1, 12)))) &&
    (value.growing_season === null || (typeof value.growing_season === 'string' && Object.hasOwn(seasons, value.growing_season))) &&
    range(value.ph_range, 0, 14) && range(value.vegetative_daily_mean_c, -100, 100) &&
    Array.isArray(value.soil_types) && value.soil_types.every(isSoil) && (value.drainage === null || typeof value.drainage === 'boolean') &&
    validReferences(value.sources) && validTranslations(value.translations)
}
export function isCropCatalog(value: unknown): value is CropCatalog {
  return isRecord(value) && text(value.reference_version) && Array.isArray(value.crops) &&
    value.crops.length === cropIds.length && value.crops.every(reference) && unique(value.crops.map((item) => item.crop))
}
function factor(value: unknown): value is CropFactor {
  return isRecord(value) && member(factorNames, value.name) && member(factorStatuses, value.status) && text(value.reason) &&
    (value.source === null || member(sources, value.source)) && integer(value.weight, 0, 2) &&
    (value.input_value === null || typeof value.input_value === 'boolean' || text(value.input_value) ||
      (typeof value.input_value === 'number' && Number.isFinite(value.input_value))) && validTranslations(value.translations)
}
function factorList(value: unknown): value is CropFactorName[] {
  return Array.isArray(value) && unique(value) && value.every((item) => member(factorNames, item))
}
function assessment(value: unknown): value is CropAssessment {
  if (!isRecord(value) || !isCrop(value.crop) || !Array.isArray(value.factors) || !value.factors.every(factor) ||
    value.factors.length !== factorNames.length || !unique(value.factors.map((item) => item.name)) ||
    !Array.isArray(value.limitations) || !value.limitations.length || !value.limitations.every(text) ||
    !validReferences(value.sources) || !validTranslations(value.translations) ||
    !factorList(value.matched_conditions) || !factorList(value.unmatched_conditions) || !factorList(value.missing_inputs) ||
    !isRecord(value.coverage)) return false
  const coverage = value.coverage
  const { applicable_factors: applicableNames, evaluated_factors: evaluatedNames } = coverage
  if (!integer(coverage.applicable_weight, 0, 16) || !integer(coverage.evaluated_weight, 0, coverage.applicable_weight) ||
    !integer(coverage.matched_weight, 0, coverage.evaluated_weight) ||
    !factorList(applicableNames) || !factorList(evaluatedNames)) return false
  const region = value.factors.find(({ name }) => name === 'location')
  for (const [names, status] of [[value.matched_conditions, 'within_reference'], [value.unmatched_conditions, 'outside_reference'],
    [value.missing_inputs, 'missing_input']] as const) {
    const actual = value.factors.filter((item) => item.status === status).map((item) => item.name)
    if (names.length !== actual.length || !actual.every((name) => names.includes(name))) return false
  }
  const applicable = value.factors.filter((item) => item.weight > 0 && region?.status === 'within_reference')
  const evaluated = applicable.filter((item) => item.status === 'within_reference' || item.status === 'outside_reference')
  if (applicable.length !== applicableNames.length || evaluated.length !== evaluatedNames.length ||
    !applicable.every((item) => applicableNames.includes(item.name)) ||
    !evaluated.every((item) => evaluatedNames.includes(item.name)) ||
    applicable.reduce((sum, item) => sum + item.weight, 0) !== coverage.applicable_weight ||
    evaluated.reduce((sum, item) => sum + item.weight, 0) !== coverage.evaluated_weight ||
    evaluated.reduce((sum, item) => sum + (item.status === 'within_reference' ? item.weight : 0), 0) !== coverage.matched_weight) return false

  if (value.status === 'scored') {
    return score(value.score) && applicable.length >= 2 && applicable.length === evaluated.length &&
      Math.abs(value.score - 100 * coverage.matched_weight / coverage.applicable_weight) <= 0.051
  }
  return value.score === null && (value.status === 'outside_reference_scope'
    ? region?.status === 'outside_reference'
    : value.status === 'insufficient_information' && region?.status !== 'outside_reference')
}
export function isSuitability(value: unknown): value is SuitabilityResponse {
  if (!isRecord(value) || !text(value.reference_version) || !Array.isArray(value.assessments) ||
    value.assessments.length === 0 || value.assessments.length > cropIds.length || !value.assessments.every(assessment) ||
    !unique(value.assessments.map((item) => item.crop)) || !Array.isArray(value.ranked_matches) || value.ranked_matches.length > 3) return false
  const assessments = value.assessments
  const cohorts = new Set(assessments.filter((item) => item.score !== null)
    .map((item) => [...item.coverage.evaluated_factors].sort().join(',')))
  if (cohorts.size > 1) return value.ranking_status === 'different_evidence_coverage' && value.ranked_matches.length === 0
  if (value.ranking_status === 'ranked') {
    const expected = assessments.flatMap((item) => item.score !== null && item.score > 0 ? [{ crop: item.crop, score: item.score }] : [])
      .sort((a, b) => b.score - a.score || a.crop.localeCompare(b.crop, 'en')).slice(0, 3)
    return expected.length > 0 && value.ranked_matches.length === expected.length && value.ranked_matches.every((item, index) =>
      isRecord(item) && item.crop === expected[index].crop && item.score === expected[index].score)
  }
  return value.ranking_status === 'insufficient_comparable_evidence' && !value.ranked_matches.length &&
    !assessments.some((item) => item.score !== null && item.score > 0)
}
export function isCropModelStatus(value: unknown): value is CropModelStatus {
  return isRecord(value) && value.prediction_available === false && value.production_eligible === false &&
    value.educational_benchmark === 'offline_only' && Array.isArray(value.blockers) && value.blockers.length > 0 &&
    unique(value.blockers) && value.blockers.every((blocker) => member(blockerIds, blocker))
}

const prefix = '/api/v1/crop'
export const getCropCatalog = (options: ReadOptions) => requestJson(prefix + '/catalog', isCropCatalog, options)
export const getCropModelStatus = (options: ReadOptions) => requestJson(prefix + '/model/status', isCropModelStatus, options)
export const assessCropSite = (body: SuitabilityRequest, options: ReadOptions) =>
  requestJson(prefix + '/suitability', (value): value is SuitabilityResponse => {
    const expected: readonly CropId[] = body.crops ?? cropIds
    return isSuitability(value) && value.assessments.length === expected.length &&
      value.assessments.every(({ crop }) => expected.includes(crop))
  }, { ...options, method: 'POST', json: body })
