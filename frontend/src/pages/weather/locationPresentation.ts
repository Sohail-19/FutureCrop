import type { FarmProfile } from '../../api/profiles'
import type { SelectedLocation } from './LocationSelector'

export function uniquePlaceParts(...parts: (string | null | undefined)[]) {
  const seen = new Set<string>()
  return parts.filter((part): part is string => {
    const key = part?.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function savedFarmLocation(farm: FarmProfile | null): SelectedLocation | null {
  return farm?.coordinates ? {
    ...farm.coordinates,
    label: farm.locality ?? farm.farm_name,
    context: uniquePlaceParts(farm.locality ?? farm.farm_name, farm.district, farm.state).slice(1).join(', '),
  } : null
}
