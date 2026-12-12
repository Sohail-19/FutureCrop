import { useState } from 'react'
import type { FormEvent } from 'react'
import { areaUnits, deleteFarm, getFarm, irrigationMethods, saveFarm, seasons, soilTypes } from '../../api/profiles'
import type { FarmInput, FarmProfile, SoilMeasurements } from '../../api/profiles'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { LocationSelector } from '../weather/LocationSelector'
import type { SelectedLocation } from '../weather/LocationSelector'
import { profileNumber, profileOptions, profileText } from './fields'
import { ProfileDetails, ProfileWorkspace, SaveActions } from './ProfileWorkspace'
import type { ProfileFormProps } from './ProfileWorkspace'

const measurementFields = [
  ['nitrogen_mg_kg', 'Nitrogen (mg/kg)', 1_000_000],
  ['phosphorus_mg_kg', 'Phosphorus (mg/kg)', 1_000_000],
  ['potassium_mg_kg', 'Potassium (mg/kg)', 1_000_000],
  ['ph', 'Soil pH', 14],
] as const satisfies readonly (readonly [keyof SoilMeasurements, string, number])[]

function locationFrom(farm: FarmProfile | null): SelectedLocation | null {
  if (!farm?.coordinates) return null
  return { ...farm.coordinates, label: farm.locality ?? 'Saved farm coordinates', state: farm.state, district: farm.district,
    locality: farm.locality }
}

function FarmEditor({ existing, pending, onSave, onCancel }: ProfileFormProps<FarmProfile, FarmInput>) {
  const [location, setLocation] = useState(() => locationFrom(existing))
  const [place, setPlace] = useState({
    state: existing?.state ?? '', district: existing?.district ?? '', locality: existing?.locality ?? '',
  })
  const [errors, setErrors] = useState<{ area?: string; current_crops?: string }>({})

  function selectLocation(next: SelectedLocation) {
    setLocation(next)
    if (next.locality) setPlace({ state: next.state ?? '', district: next.district ?? '', locality: next.locality })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const name = profileText(values, 'farm_name')
    const area = profileNumber(values, 'area')
    const crops = (profileText(values, 'current_crops') ?? '').split(',').map((crop) => crop.trim()).filter(Boolean)
    setErrors({})
    if (area === null || area <= 0) {
      setErrors({ area: 'Enter a land area greater than zero.' })
      form.querySelector<HTMLInputElement>('[name="area"]')?.focus()
      return
    }
    if (crops.length > 12 || crops.some((crop) => crop.length > 50)) {
      setErrors({ current_crops: 'Enter up to 12 crop names, with up to 50 characters per name.' })
      form.querySelector<HTMLInputElement>('[name="current_crops"]')?.focus()
      return
    }
    if (!name) return
    onSave({
      farm_name: name, area, area_unit: values.get('area_unit') as FarmInput['area_unit'],
      coordinates: location ? { latitude: location.latitude, longitude: location.longitude } : null,
      state: profileText(values, 'state'), district: profileText(values, 'district'), locality: profileText(values, 'locality'),
      soil_type: profileText(values, 'soil_type') as FarmInput['soil_type'],
      soil_measurements: {
        nitrogen_mg_kg: profileNumber(values, 'nitrogen_mg_kg'), phosphorus_mg_kg: profileNumber(values, 'phosphorus_mg_kg'),
        potassium_mg_kg: profileNumber(values, 'potassium_mg_kg'), ph: profileNumber(values, 'ph'),
      },
      irrigation_method: profileText(values, 'irrigation_method') as FarmInput['irrigation_method'],
      current_crops: crops, growing_season: profileText(values, 'growing_season') as FarmInput['growing_season'],
    })
  }

  return <>
    <fieldset className="grid gap-3" disabled={pending}>
      <LocationSelector heading="Farm location (optional)" location={location} onSelect={selectLocation} />
      {location && <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setLocation(null)}>Remove coordinates</Button>}
      <p className="text-sm text-muted">Saving stores any selected coordinates in your private profile. Place search sends your typed query to the weather geocoding provider.</p>
    </fieldset>
    <Card>
      <form aria-label="Farm profile details" onSubmit={submit} autoComplete="off">
        <fieldset disabled={pending} className="grid gap-4">
          <legend className="mb-4 text-lg font-bold">Farm details</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Farm name" name="farm_name" defaultValue={existing?.farm_name} required maxLength={100} pattern={'.*\\S.*'} />
            <Input label="Locality (optional)" name="locality" value={place.locality} maxLength={120}
              onChange={(event) => setPlace({ ...place, locality: event.target.value })} />
            <Input label="State (optional)" name="state" value={place.state} maxLength={120}
              onChange={(event) => setPlace({ ...place, state: event.target.value })} />
            <Input label="District (optional)" name="district" value={place.district} maxLength={120}
              onChange={(event) => setPlace({ ...place, district: event.target.value })} />
            <Input label="Land area" name="area" type="number" min={0} max={1_000_000_000} step="any"
              defaultValue={existing?.area} required error={errors.area} onChange={() => setErrors((previous) => ({ ...previous, area: undefined }))} />
            <Select label="Area unit" name="area_unit" defaultValue={existing?.area_unit ?? 'ha'} options={profileOptions(areaUnits)} />
            <Select label="Soil type" name="soil_type" defaultValue={existing?.soil_type ?? ''} options={profileOptions(soilTypes, 'Unknown')} />
            <Select label="Irrigation method" name="irrigation_method" defaultValue={existing?.irrigation_method ?? ''}
              options={profileOptions(irrigationMethods, 'Unspecified')} />
            <Input label="Current crops (optional)" name="current_crops" defaultValue={existing?.current_crops.join(', ')} maxLength={612}
              helperText="Separate crop names with commas." error={errors.current_crops}
              onChange={() => setErrors((previous) => ({ ...previous, current_crops: undefined }))} />
            <Select label="Growing season" name="growing_season" defaultValue={existing?.growing_season ?? ''}
              options={profileOptions(seasons, 'Unspecified')} />
          </div>
          <fieldset className="border-t border-line pt-4">
            <legend className="pe-2 text-base font-bold">Measured soil values (optional)</legend>
            <p className="mb-3 text-sm text-muted">Enter readings from a soil test. Use mg/kg for nitrogen, phosphorus, and potassium. Leave unavailable readings blank.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {measurementFields.map(([name, label, max]) => <Input key={name} name={name} label={label} type="number" min={0} max={max}
                step="any" defaultValue={existing?.soil_measurements[name] ?? ''} />)}
            </div>
          </fieldset>
          <SaveActions pending={pending} onCancel={onCancel} />
        </fieldset>
      </form>
    </Card>
  </>
}

const displayNumber = new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 8 })

export function FarmProfilePage() {
  return <ProfileWorkspace title="Farm profile" load={getFarm} save={saveFarm} remove={deleteFarm}
    editor={FarmEditor}
    details={(farm) => <>
      <ProfileDetails fields={[
        ['Farm name', farm.farm_name], ['Locality', farm.locality], ['State', farm.state], ['District', farm.district],
        ['Coordinates', farm.coordinates ? farm.coordinates.latitude + '°, ' + farm.coordinates.longitude + '°' : null],
        ['Land area', displayNumber.format(farm.area) + ' · ' + areaUnits[farm.area_unit]],
        ['Normalized area', displayNumber.format(farm.area_hectares) + ' ha'],
        ['Soil type', farm.soil_type ? soilTypes[farm.soil_type] : null],
        ['Irrigation method', farm.irrigation_method ? irrigationMethods[farm.irrigation_method] : null],
        ['Current crops', farm.current_crops.join(', ') || null],
        ['Growing season', farm.growing_season ? seasons[farm.growing_season] : null],
      ]} />
      <h2 className="mt-5 mb-3 border-t border-line pt-4 text-lg font-bold">Measured soil values</h2>
      <p className="mb-3 text-sm text-muted">These readings come from your soil test. Weather-model estimates appear separately in AgriWeather.</p>
      <ProfileDetails fields={measurementFields.map(([key, label]) => [label, farm.soil_measurements[key]])} />
    </>} />
}
