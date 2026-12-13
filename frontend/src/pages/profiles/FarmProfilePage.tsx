import { useState } from 'react'
import type { FormEvent } from 'react'
import { areaUnits, deleteFarm, getFarm, irrigationMethods, saveFarm, seasons, soilTypes } from '../../api/profiles'
import type { FarmInput, FarmProfile, SoilMeasurements } from '../../api/profiles'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { LocationSelector } from '../weather/LocationSelector'
import type { SelectedLocation } from '../weather/LocationSelector'
import { profileNumber, profileOptions, profileText } from './fields'
import { ProfileDetails, ProfileSection, ProfileWorkspace, SaveActions } from './ProfileWorkspace'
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
    if (next.locality !== undefined || next.state !== undefined || next.district !== undefined) {
      setPlace({ state: next.state ?? '', district: next.district ?? '', locality: next.locality ?? '' })
    }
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
    <fieldset className="grid min-w-0 gap-3" disabled={pending}>
      <legend className="sr-only">Farm location controls</legend>
      <LocationSelector heading="Farm location (optional)" location={location} onSelect={selectLocation} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Saving stores selected coordinates in your private profile. Place search sends your typed query to the geocoding provider.</p>
        {location && <Button variant="outline" size="sm" onClick={() => setLocation(null)}>Remove coordinates</Button>}
      </div>
    </fieldset>
    <form aria-label="Farm profile details" onSubmit={submit} autoComplete="off">
      <fieldset disabled={pending} className="grid min-w-0 gap-4">
        <legend className="sr-only">Edit farm profile details</legend>
        <div className="profile-sections">
          <ProfileSection title="Farm identity and location" icon="pin">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Farm name" name="farm_name" defaultValue={existing?.farm_name} required maxLength={100} pattern={'.*\\S.*'} />
              <Input label="Locality (optional)" name="locality" value={place.locality} maxLength={120}
                onChange={(event) => setPlace({ ...place, locality: event.target.value })} />
              <Input label="State (optional)" name="state" value={place.state} maxLength={120}
                onChange={(event) => setPlace({ ...place, state: event.target.value })} />
              <Input label="District (optional)" name="district" value={place.district} maxLength={120}
                onChange={(event) => setPlace({ ...place, district: event.target.value })} />
            </div>
          </ProfileSection>
          <ProfileSection title="Land area" icon="area">
            <div className="grid gap-4">
              <Input label="Land area" name="area" type="number" min={0} max={1_000_000_000} step="any"
                defaultValue={existing?.area} required error={errors.area} onChange={() => setErrors((previous) => ({ ...previous, area: undefined }))} />
              <Select label="Area unit" name="area_unit" defaultValue={existing?.area_unit ?? 'ha'} options={profileOptions(areaUnits)} />
            </div>
          </ProfileSection>
          <ProfileSection title="Soil information" icon="soil" className="profile-full-width">
            <div className="grid gap-4">
              <div className="max-w-sm">
                <Select label="Soil type" name="soil_type" defaultValue={existing?.soil_type ?? ''} options={profileOptions(soilTypes, 'Unknown')} />
              </div>
              <fieldset className="min-w-0 border-t border-line pt-3">
                <legend className="pe-2 text-sm font-bold">Measured soil values (optional)</legend>
                <p className="mb-3 text-sm text-muted">Use your soil test results. Enter N, P, and K in mg/kg and leave unavailable readings blank.</p>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {measurementFields.map(([name, label, max]) => <Input key={name} name={name} label={label} type="number" min={0} max={max}
                    step="any" defaultValue={existing?.soil_measurements[name] ?? ''} />)}
                </div>
              </fieldset>
            </div>
          </ProfileSection>
          <ProfileSection title="Irrigation" icon="rain">
            <Select label="Irrigation method" name="irrigation_method" defaultValue={existing?.irrigation_method ?? ''}
              options={profileOptions(irrigationMethods, 'Unspecified')} />
          </ProfileSection>
          <ProfileSection title="Current crops and growing season" icon="crop">
            <div className="grid gap-4">
              <Input label="Current crops (optional)" name="current_crops" defaultValue={existing?.current_crops.join(', ')} maxLength={612}
                helperText="Separate crop names with commas." error={errors.current_crops}
                onChange={() => setErrors((previous) => ({ ...previous, current_crops: undefined }))} />
              <Select label="Growing season" name="growing_season" defaultValue={existing?.growing_season ?? ''}
                options={profileOptions(seasons, 'Unspecified')} />
            </div>
          </ProfileSection>
        </div>
        <SaveActions pending={pending} onCancel={onCancel} />
      </fieldset>
    </form>
  </>
}

const displayNumber = new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 8 })

export function FarmProfilePage() {
  return <ProfileWorkspace title="Farm profile" icon="crop" load={getFarm} save={saveFarm} remove={deleteFarm}
    editor={FarmEditor}
    details={(farm) => <>
      <ProfileSection title="Farm identity and location" icon="pin">
        <ProfileDetails fields={[
          ['Farm name', farm.farm_name], ['Locality', farm.locality], ['State', farm.state], ['District', farm.district],
          ['Coordinates', farm.coordinates ? farm.coordinates.latitude + '°, ' + farm.coordinates.longitude + '°' : null],
        ]} />
      </ProfileSection>
      <ProfileSection title="Land area" icon="area">
        <ProfileDetails fields={[
          ['Saved area', displayNumber.format(farm.area) + ' · ' + areaUnits[farm.area_unit]],
          ['Normalized area', displayNumber.format(farm.area_hectares) + ' ha'],
        ]} />
      </ProfileSection>
      <ProfileSection title="Soil information" icon="soil" className="profile-full-width">
        <ProfileDetails fields={[[ 'Soil type', farm.soil_type ? soilTypes[farm.soil_type] : null ]]} />
        <h3 className="mt-4 mb-2 border-t border-line pt-4 text-base font-bold">Measured soil values</h3>
        <p className="mb-3 text-sm text-muted">These readings come from your soil test. Weather-model estimates appear in AgriWeather.</p>
        <ProfileDetails fields={measurementFields.map(([key, label]) => [label, farm.soil_measurements[key]])} />
      </ProfileSection>
      <ProfileSection title="Irrigation" icon="rain">
        <ProfileDetails fields={[[ 'Irrigation method', farm.irrigation_method ? irrigationMethods[farm.irrigation_method] : null ]]} />
      </ProfileSection>
      <ProfileSection title="Current crops and growing season" icon="crop">
        <ProfileDetails fields={[
          ['Current crops', farm.current_crops.join(', ') || null],
          ['Growing season', farm.growing_season ? seasons[farm.growing_season] : null],
        ]} />
      </ProfileSection>
    </>} />
}
