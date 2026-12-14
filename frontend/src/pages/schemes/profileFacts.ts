import type { FarmProfile, FarmerProfile } from '../../api/profiles'
import type { RuleField } from '../../api/schemes'

export const stateOptions = [
  ['AN', 'Andaman and Nicobar Islands', 'अंडमान और निकोबार द्वीपसमूह'], ['AP', 'Andhra Pradesh', 'आंध्र प्रदेश'],
  ['AR', 'Arunachal Pradesh', 'अरुणाचल प्रदेश'], ['AS', 'Assam', 'असम'], ['BR', 'Bihar', 'बिहार'],
  ['CH', 'Chandigarh', 'चंडीगढ़'], ['CG', 'Chhattisgarh', 'छत्तीसगढ़'],
  ['DH', 'Dadra and Nagar Haveli and Daman and Diu', 'दादरा और नगर हवेली और दमन और दीव'],
  ['DL', 'Delhi', 'दिल्ली'], ['GA', 'Goa', 'गोवा'], ['GJ', 'Gujarat', 'गुजरात'], ['HR', 'Haryana', 'हरियाणा'],
  ['HP', 'Himachal Pradesh', 'हिमाचल प्रदेश'], ['JK', 'Jammu and Kashmir', 'जम्मू और कश्मीर'],
  ['JH', 'Jharkhand', 'झारखंड'], ['KA', 'Karnataka', 'कर्नाटक'], ['KL', 'Kerala', 'केरल'],
  ['LA', 'Ladakh', 'लद्दाख'], ['LD', 'Lakshadweep', 'लक्षद्वीप'], ['MP', 'Madhya Pradesh', 'मध्य प्रदेश'],
  ['MH', 'Maharashtra', 'महाराष्ट्र'], ['MN', 'Manipur', 'मणिपुर'], ['ML', 'Meghalaya', 'मेघालय'],
  ['MZ', 'Mizoram', 'मिज़ोरम'], ['NL', 'Nagaland', 'नागालैंड'], ['OD', 'Odisha', 'ओडिशा'],
  ['PY', 'Puducherry', 'पुदुच्चेरी'], ['PB', 'Punjab', 'पंजाब'], ['RJ', 'Rajasthan', 'राजस्थान'],
  ['SK', 'Sikkim', 'सिक्किम'], ['TN', 'Tamil Nadu', 'तमिलनाडु'], ['TS', 'Telangana', 'तेलंगाना'],
  ['TR', 'Tripura', 'त्रिपुरा'], ['UP', 'Uttar Pradesh', 'उत्तर प्रदेश'],
  ['UK', 'Uttarakhand', 'उत्तराखंड'], ['WB', 'West Bengal', 'पश्चिम बंगाल'],
] as const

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
