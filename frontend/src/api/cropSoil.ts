import { requestJson } from './client'
import type { ReadOptions } from './client'
import { cropIds, member, number, sources, text, validReferences, validTranslations } from './crop'
import type { CropId, CropSite, Reference } from './crop'
import { isRecord } from './validators'
import type { Translated } from '../i18n/localizedText'

export const nutrients = ['nitrogen', 'phosphorus', 'potassium'] as const
export const nutrientUnits = ['unknown', 'kg_ha', 'mg_kg', 'ppm'] as const
export const nutrientBases = ['unknown', 'elemental', 'p2o5', 'k2o'] as const
export const nutrientMethods = {
  nitrogen: ['unknown', 'alkaline_permanganate'],
  phosphorus: ['unknown', 'olsen', 'bray_1'],
  potassium: ['unknown', 'neutral_ammonium_acetate'],
} as const
export const phMethods = ['unknown', 'water_1_2', 'calcium_chloride_1_2'] as const
export const growthStages = ['pre_planting', 'establishment', 'vegetative', 'reproductive', 'maturity'] as const
export const additionalProperties = ['electrical_conductivity', 'organic_carbon'] as const
export const additionalMethods = {
  electrical_conductivity: ['unknown', 'saturated_paste', 'water_1_2'],
  organic_carbon: ['unknown', 'walkley_black', 'dry_combustion'],
} as const
export const additionalUnits = {
  electrical_conductivity: ['unknown', 'ds_m'],
  organic_carbon: ['unknown', 'percent'],
} as const
export type AdditionalProperty = typeof additionalProperties[number]
export type AdditionalReading = {
  value: number; source: 'laboratory_test'
  unit: typeof additionalUnits[AdditionalProperty][number]
  method: typeof additionalMethods[AdditionalProperty][number]
}
const properties = ['ph', ...nutrients, 'texture', 'drainage', ...additionalProperties] as const
const statuses = ['missing', 'unclassified', 'low', 'medium', 'high', 'acidic', 'neutral', 'alkaline', 'reported', 'check_drainage'] as const
const fertilizerStatuses = ['outside_reference_scope', 'insufficient_information', 'general_guidance'] as const

export type Nutrient = typeof nutrients[number]
export type GrowthStage = typeof growthStages[number]
type Method = typeof nutrientMethods[Nutrient][number]
export type NutrientReading = {
  value: number; source: 'laboratory_test' | 'farm_profile' | 'manual'
  unit: typeof nutrientUnits[number]; basis: typeof nutrientBases[number]; method: Method
}
export type SoilHealthInput = {
  site: CropSite; ph_method: typeof phMethods[number]; nutrients: Partial<Record<Nutrient, NutrientReading>>
} & Partial<Record<AdditionalProperty, AdditionalReading | null>>
export type SoilFinding = Translated & {
  property: typeof properties[number]; status: typeof statuses[number]; reason: string
  value: string | number | boolean | null; source: typeof sources[number] | null
  unit: typeof nutrientUnits[number] | AdditionalReading['unit'] | 'ph' | null; method: Method | AdditionalReading['method'] | typeof phMethods[number] | null
  basis: typeof nutrientBases[number] | null; reference_range: [number, number] | null
}
export type SoilHealth = Translated & { findings: SoilFinding[]; next_steps: string[]; sources: Reference[] }
type FertilizerInput = SoilHealthInput & { crop: CropId; stage?: GrowthStage }
export type FertilizerAdvice = Translated & {
  crop: CropId; scope: string; status: typeof fertilizerStatuses[number]
  guidance: string[]; missing: string[]; soil_evidence: SoilFinding[]; sources: Reference[]
}

function finding(value: unknown): value is SoilFinding {
  if (!isRecord(value) || !member(properties, value.property) || !member(statuses, value.status) ||
      !text(value.reason) || !validTranslations(value.translations)) return false
  const { source, unit, basis, method, reference_range: range, property, status } = value
  if (status === 'missing') return [value.value, source, unit, basis, method, range].every((item) => item === null)
  if (!member(sources, source)) return false
  if (property === 'texture' || property === 'drainage') {
    return member(['reported', 'check_drainage', 'unclassified'], status) &&
      (property === 'texture' ? text(value.value) : typeof value.value === 'boolean') &&
      [unit, basis, method, range].every((item) => item === null)
  }
  if (property === 'ph') {
    return number(value.value, 0, 14) && unit === 'ph' && basis === null && member(phMethods, method) &&
      (status === 'unclassified' ? range === null :
        member(['acidic', 'neutral', 'alkaline'], status) && Array.isArray(range) && range.length === 2 && range.every((item) => item === 7))
  }
  if (member(additionalProperties, property)) {
    return status === 'unclassified' && number(value.value, 0, property === 'organic_carbon' && unit === 'percent' ? 100 : Infinity) &&
      member(additionalUnits[property], unit) && member(additionalMethods[property], method) && basis === null && range === null
  }
  const knownMethod = Object.values(nutrientMethods).some((methods) => member(methods, method))
  return number(value.value, 0, Infinity) && member(nutrientUnits, unit) && member(nutrientBases, basis) && knownMethod &&
    (status === 'unclassified' ? range === null :
      member(['low', 'medium', 'high'], status) && unit === 'kg_ha' && basis === 'elemental' &&
      Array.isArray(range) && range.length === 2 && number(range[0], 0, Infinity) && number(range[1], range[0], Infinity))
}

function findings(value: unknown): value is SoilFinding[] {
  return Array.isArray(value) && value.every(finding) && new Set(value.map((item) => item.property)).size === value.length
}

const messages = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 8 && value.every(text)
export function isSoilHealth(value: unknown): value is SoilHealth {
  if (!isRecord(value) || !findings(value.findings)) return false
  const present = new Set(value.findings.map((item) => item.property))
  const base = properties.filter((item) => !member(additionalProperties, item))
  const extendedCount = additionalProperties.filter((item) => present.has(item)).length
  return base.every((item) => present.has(item)) && (extendedCount === 0 || extendedCount === additionalProperties.length) &&
    messages(value.next_steps) && value.next_steps.length > 0 && validReferences(value.sources) && validTranslations(value.translations)
}

export function isFertilizerAdvice(value: unknown): value is FertilizerAdvice {
  return isRecord(value) && member(cropIds, value.crop) && text(value.scope) && member(fertilizerStatuses, value.status) &&
    messages(value.guidance) && value.guidance.length > 0 && messages(value.missing) && findings(value.soil_evidence) &&
    value.soil_evidence.every((item) => item.status !== 'missing') && validReferences(value.sources) && validTranslations(value.translations)
}

export const getSoilHealth = (json: SoilHealthInput, options: ReadOptions) =>
  requestJson('/api/v1/crop/soil-health', isSoilHealth, { ...options, method: 'POST', json })
export const getFertilizerAdvice = (json: FertilizerInput, options: ReadOptions) =>
  requestJson('/api/v1/crop/fertilizer-advice', (value): value is FertilizerAdvice => isFertilizerAdvice(value) && value.crop === json.crop,
    { ...options, method: 'POST', json })
