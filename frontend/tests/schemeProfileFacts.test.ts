import { expect, test } from 'vitest'
import { mergeSavedAnswers, savedAnswers } from '../src/pages/schemes/profileFacts'
import { sampleFarmer, sampleFarm } from './fixtures/profiles'

test('normalizes residence and farm separately without copying private profile details', () => {
  const farmer = { ...sampleFarmer, state: ' उत्तर प्रदेश ' }
  const farm = { ...sampleFarm, state: ' Maharashtra ' }
  const { answers } = savedAnswers(farmer, farm, ['residence_state', 'farm_state', 'crop', 'income_taxpayer', 'land_tenure'])
  expect(answers).toEqual({
    residence_state: { value: 'UP', origin: 'profile' },
    farm_state: { value: 'MH', origin: 'profile' },
    crop: { value: 'Rice, Pulses', origin: 'profile' },
  })
})

test('provides a compatible acreage reference without asserting it is the total legal holding', () => {
  const { answers, plot } = savedAnswers(null, sampleFarm, ['landholding_hectares'])
  expect(answers).toEqual({})
  expect(plot).toEqual({ area: 2, area_unit: 'acre', area_hectares: 0.80937128448 })
})

test('preserves manual values and intentionally unanswered fields during import', () => {
  const saved = savedAnswers(sampleFarmer, sampleFarm, ['farm_state', 'residence_state', 'crop'])
  expect(mergeSavedAnswers({
    farm_state: { value: 'MH', origin: 'manual' },
    crop: { value: '', origin: 'manual' },
  }, saved.answers)).toEqual({
    farm_state: { value: 'MH', origin: 'manual' },
    residence_state: { value: 'BR', origin: 'profile' },
    crop: { value: '', origin: 'manual' },
  })
})

test('unrecognized profile locations and unanswered ownership stay unknown', () => {
  const farm = { ...sampleFarm, state: 'Unrecognized fixture place' }
  expect(savedAnswers(null, farm, ['farm_state', 'land_tenure', 'irrigation_available'])).toEqual({ answers: {}, plot: null })
})
