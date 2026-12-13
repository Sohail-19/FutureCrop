// Structural fixtures for UI tests. Real rule results are exercised against FastAPI in Playwright.
import { blockerIds, cropIds, factorNames } from '../../src/api/crop'
import type { CropAssessment, CropCatalog, CropFactor, CropFactorName, CropId, CropModelStatus, SuitabilityResponse } from '../../src/api/crop'

const scopes: Record<CropId, string> = {
  rice: 'Tamil Nadu', wheat: 'Punjab', maize: 'Tamil Nadu', mustard: 'Haryana',
  potato: 'Tamil Nadu plains', cotton: 'Tamil Nadu', sugarcane: 'Tamil Nadu',
}
const sources = [{ title: 'Agronomy fixture reference', url: 'https://agriculture.example.test/reference' }]
const version = 'india-crop-reference-v2'

export const cropCatalogFixture: CropCatalog = {
  reference_version: version,
  crops: cropIds.map((crop) => ({
    crop, region: scopes[crop], season: 'Local fixture season', planting_months: null, growing_season: null,
    temperature: 'Fixture temperatures', vegetative_daily_mean_c: null, soil_types: ['loamy'],
    soils: 'Fixture soil guidance', ph_range: [6.5, 7.5], drainage: true, water: 'Fixture water guidance',
    limitation: 'Fixture reference limit', sources,
  })),
}
export const cropModelFixture: CropModelStatus = {
  prediction_available: false, production_eligible: false, educational_benchmark: 'offline_only', blockers: [...blockerIds],
}

type State = 'scored' | 'missing' | 'outside'
function assessment(crop: CropId, mode: State): CropAssessment {
  const within = mode !== 'outside'
  const scored = mode === 'scored'
  const weights: Partial<Record<CropFactorName, number>> = { soil_ph: 2, well_drained: 1 }
  const factors = factorNames.map((name): CropFactor => {
    const factor: CropFactor = { name, status: 'reference_only', reason: 'Fixture context', source: null, input_value: null, weight: weights[name] ?? 0 }
    if (name === 'location') {
      return { ...factor, status: within ? 'within_reference' : 'outside_reference', reason: 'Reviewed geographic scope is Punjab.',
        input_value: within ? 'punjab' : 'kerala', source: 'manual',
        translations: { reason: [{ key: 'reviewed_scope', params: { region: 'Punjab' } }] } }
    }
    if (!factor.weight) return factor
    if (!within) return { ...factor, status: 'not_assessed' }
    if (!scored) return { ...factor, status: 'missing_input' }
    return name === 'soil_ph'
      ? { ...factor, status: 'within_reference', source: 'laboratory_test', input_value: 7.2,
        reason: 'Compare with the laboratory pH reference band 6.5–7.5.',
        translations: { reason: [{ key: 'laboratory_ph_band', params: { low: 6.5, high: 7.5 } }] } }
      : { ...factor, status: 'outside_reference', source: 'field_observation', input_value: false }
  })
  const applicability: CropFactorName[] = within ? ['soil_ph', 'well_drained'] : []
  return {
    crop, status: scored ? 'scored' : within ? 'insufficient_information' : 'outside_reference_scope',
    score: scored ? 66.7 : null, factors, sources, limitations: ['Example fixture limits.'],
    matched_conditions: scored ? ['location', 'soil_ph'] : within ? ['location'] : [],
    unmatched_conditions: scored ? ['well_drained'] : within ? [] : ['location'],
    missing_inputs: mode === 'missing' ? applicability : [],
    coverage: {
      applicable_factors: applicability, evaluated_factors: scored ? applicability : [],
      applicable_weight: within ? 3 : 0, evaluated_weight: scored ? 3 : 0, matched_weight: scored ? 2 : 0,
    },
  }
}
export function suitabilityFixture(mode: State = 'scored'): SuitabilityResponse {
  return {
    reference_version: version,
    assessments: cropIds.map((crop) => assessment(crop, crop === 'wheat' ? mode : 'outside')),
    ranked_matches: mode === 'scored' ? [{ crop: 'wheat', score: 66.7 }] : [],
    ranking_status: mode === 'scored' ? 'ranked' : 'insufficient_comparable_evidence',
  }
}
