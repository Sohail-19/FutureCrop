import type { FarmProfile, FarmerProfile } from '../../api/profiles'
import type { Facts, RuleField } from '../../api/schemes'

import { stateOptions } from '../../i18n/indianStates'
export { stateOptions } from '../../i18n/indianStates'

function stateCode(state: string | null | undefined) {
  const name = state?.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  return stateOptions.find((item) => item.some((namePart) => namePart.toLowerCase() === name))?.[0] ??
    ({ 'nct of delhi': 'DL', 'national capital territory of delhi': 'DL', orissa: 'OD', 'jammu & kashmir': 'JK' } as Record<string, string>)[name ?? '']
}

export type DraftField = RuleField | 'area_unit'
export type Draft = Partial<Record<DraftField, { value: string; origin: 'profile' | 'manual' }>>
export type PlotReference = Pick<FarmProfile, 'area' | 'area_unit' | 'area_hectares'>

export function savedAnswers(farmer: FarmerProfile | null, farm: FarmProfile | null, fields: RuleField[]) {
  const answers: Draft = {}
  const entries: Partial<Record<RuleField, string | undefined>> = {
    residence_state: stateCode(farmer?.state),
    farm_state: stateCode(farm?.state),
    crop: farm?.current_crops.join(', '),
  }
  for (const field of fields) {
    const value = entries[field]
    if (value) answers[field] = { value, origin: 'profile' }
  }
  // A saved plot's measured area is not proof of the total holding or land tenure.
  const plot = fields.includes('landholding_hectares') && farm
    ? { area: farm.area, area_unit: farm.area_unit, area_hectares: farm.area_hectares } : null
  return { answers, plot }
}

export function mergeSavedAnswers(draft: Draft, saved: Draft): Draft {
  return { ...saved, ...draft }
}

export const eligibilityAreaUnits = ['ha', 'acre', 'm2'] as const

export function parseAnswers(draft: Draft, fields: RuleField[]): { facts: Facts; errors: Partial<Record<RuleField, string>> } {
  const facts: Facts = {}
  const errors: Partial<Record<RuleField, string>> = {}
  for (const field of fields) {
    const value = draft[field]?.value.trim()
    if (!value || value === 'prefer_not') continue
    switch (field) {
      case 'age_years': {
        const age = Number(value)
        if (/^\d{1,3}$/.test(value) && age <= 130) facts.age_years = age
        else errors[field] = 'invalid_age'
        break
      }
      case 'landholding_hectares': {
        const area = Number(value)
        const unit = eligibilityAreaUnits.find((item) => item === draft.area_unit?.value) ?? 'ha'
        if (/^(?:\d{1,10}(?:\.\d{1,8})?|\.\d{1,8})$/.test(value) && area > 0 && area <= 1_000_000_000) {
          facts.landholding = { amount: area, unit }
        } else errors[field] = 'invalid_area'
        break
      }
      case 'income_taxpayer':
      case 'irrigation_available':
        if (value === 'yes' || value === 'no') facts[field] = value === 'yes'
        break
      case 'crop':
      case 'scheme_participation': {
        if (field === 'scheme_participation' && value.toLowerCase() === 'none') {
          facts.scheme_participation = []
          break
        }
        const entries = value.split(',').map((item) => item.trim()).filter(Boolean)
        if (entries.length > 0 && entries.length <= 12 && entries.every((item) => field === 'crop'
          ? item.length <= 50 && !/\d{8,}/.test(item)
          : /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(item) && item.length <= 72)) {
          facts[field] = entries
        } else errors[field] = 'invalid_list'
        break
      }
      default:
        facts[field] = value
    }
  }
  return { facts, errors }
}
