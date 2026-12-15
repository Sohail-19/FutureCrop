import type { FarmProfile, FarmerProfile } from '../../api/profiles'
import type { RuleField } from '../../api/schemes'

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
