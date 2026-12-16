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

// The owner scenario's evidence states are checked against FastAPI in test_crop.py.
export function haryanaAssessmentFixture(): SuitabilityResponse {
  const mustard = assessment('mustard', 'missing')
  const ownerFactors: Partial<Record<CropFactorName, Partial<CropFactor>>> = {
    location: { status: 'within_reference', input_value: 'haryana', reason: 'Reviewed geographic scope is Haryana.', translations: undefined },
    season: { status: 'within_reference', weight: 1, input_value: 'rabi', source: 'manual' },
    planting_month: { status: 'outside_reference', weight: 1, input_value: 12, source: 'manual', reason: 'The reviewed Haryana mustard calendar lists October.' },
    soil_type: { status: 'incompatible_input', weight: 1, input_value: 'alluvial', source: 'manual', reason: 'The reviewed mustard reference uses sandy loam.' },
    soil_ph: { status: 'reference_only', weight: 0, input_value: 6, source: 'laboratory_test' },
    well_drained: { status: 'within_reference', weight: 1, input_value: true, source: 'field_observation' },
  }
  return {
    ...suitabilityFixture('outside'),
    assessments: cropIds.map((crop) => crop === 'mustard' ? {
      ...mustard, factors: mustard.factors.map((factor) => ({ ...factor, ...ownerFactors[factor.name] })),
      matched_conditions: ['location', 'season', 'well_drained'], unmatched_conditions: ['planting_month'], missing_inputs: [],
      coverage: { applicable_factors: ['season', 'planting_month', 'soil_type', 'well_drained'],
        evaluated_factors: ['season', 'planting_month', 'well_drained'], applicable_weight: 4, evaluated_weight: 3, matched_weight: 2 },
    } : assessment(crop, 'outside')),
  }
}

export function punjabAssessmentFixture(): SuitabilityResponse {
  const original = suitabilityFixture()
  const supported: Partial<Record<CropFactorName, Partial<CropFactor>>> = {
    season: { status: 'within_reference', weight: 1, input_value: 'rabi', source: 'manual' },
    planting_month: { input_value: 11, source: 'manual' },
    soil_type: { status: 'within_reference', weight: 1, input_value: 'loamy', source: 'manual' },
    soil_ph: { input_value: 7 },
    well_drained: { status: 'within_reference', input_value: true },
  }
  const applicable: CropFactorName[] = ['season', 'soil_ph', 'soil_type', 'well_drained']
  return {
    ...original, ranked_matches: [{ crop: 'wheat', score: 100 }],
    assessments: original.assessments.map((item) => item.crop === 'wheat' ? {
      ...item, score: 100, factors: item.factors.map((factor) => ({ ...factor, ...supported[factor.name] })),
      matched_conditions: ['location', ...applicable], unmatched_conditions: [],
      coverage: { applicable_factors: applicable, evaluated_factors: applicable, applicable_weight: 5, evaluated_weight: 5, matched_weight: 5 },
    } : item),
  }
}
