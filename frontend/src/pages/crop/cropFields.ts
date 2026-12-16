import type { CropSite, CropSoil } from '../../api/crop'
import type { FarmProfile, seasons } from '../../api/profiles'
import { findIndianState } from '../../i18n/indianStates'

export type CropDraft = {
  state: string
  customState: string
  zone: '' | 'plains' | 'hills'
  season: '' | keyof typeof seasons
  month: string
  ph: string
  soil: '' | CropSoil
  drainage: '' | 'yes' | 'no'
}

export type FieldSnapshot = { site: CropSite } | { site?: undefined; error: 'ph' | 'state' }
export type ImportedCropFields = Partial<Pick<CropDraft, 'state' | 'season' | 'soil'>>

export const blankCropDraft: CropDraft = {
  state: '', customState: '', zone: '', season: '', month: '', ph: '', soil: '', drainage: '',
}

const hindiDigits = '०१२३४५६७८९'

export function parseReportedNumber(value: string): number | undefined {
  const normalized = value.trim().replace(/[०-९]/g, (digit) => String(hindiDigits.indexOf(digit)))
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return undefined
  const number = Number(normalized)
  return Number.isFinite(number) ? number : undefined
}

export function importCropFields(draft: CropDraft, farm: FarmProfile): ImportedCropFields {
  const state = findIndianState(farm.state)?.[1]
  return {
    ...(!draft.state && state ? { state } : {}),
    ...(!draft.season && farm.growing_season ? { season: farm.growing_season } : {}),
    ...(!draft.soil && farm.soil_type ? { soil: farm.soil_type } : {}),
  }
}

export function readCropFields(draft: CropDraft, imported: ImportedCropFields, farm: FarmProfile | null, labConfirmed: boolean): FieldSnapshot {
  const state = (draft.state === 'other' ? draft.customState : draft.state).trim()
  if (draft.state === 'other' && (!state || state.length > 120)) return { error: 'state' }

  const ph = parseReportedNumber(draft.ph)
  if (draft.ph.trim() && (ph === undefined || ph > 14)) return { error: 'ph' }

  const site: CropSite = {}
  if (state) site.location = { state, source: 'manual' }
  else if (imported.state) site.location = { state: imported.state, source: 'farm_profile' }
  if (site.location && draft.zone && site.location.state.trim().toLowerCase() === 'tamil nadu') site.location.zone = draft.zone

  if (draft.season) site.season = { value: draft.season, source: 'manual' }
  else if (imported.season) site.season = { value: imported.season, source: 'farm_profile' }
  if (draft.month) site.planting_month = { value: Number(draft.month), source: 'manual' }

  if (ph !== undefined) site.soil_ph = { value: ph, source: 'laboratory_test' }
  else if (labConfirmed && farm && farm.soil_measurements.ph !== null) {
    site.soil_ph = { value: farm.soil_measurements.ph, source: 'farm_profile', laboratory_confirmed: true }
  }
  if (draft.soil) site.soil_type = { value: draft.soil, source: 'manual' }
  else if (imported.soil) site.soil_type = { value: imported.soil, source: 'farm_profile' }
  if (draft.drainage) site.well_drained = { value: draft.drainage === 'yes', source: 'field_observation' }
  return { site }
}
