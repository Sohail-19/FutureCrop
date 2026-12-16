import { useLocale } from '../../i18n/useLocale'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { areaUnits, deleteFarm, getFarm, irrigationMethods, saveFarm, seasons, soilTypes } from '../../api/profiles'
import type { FarmInput, FarmProfile, SoilMeasurements } from '../../api/profiles'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { LocationSelector } from '../weather/LocationSelector'
import type { SelectedLocation } from '../weather/LocationSelector'
import { useWeatherLocationSession } from '../weather/weatherLocationSession'
import { profileNumber, profileOptionLabel, profileOptions, profileText } from './fields'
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
  return { ...farm.coordinates, label: farm.locality ?? 'Saved farm coordinates', labelKey: farm.locality ? undefined : 'saved_coordinates', state: farm.state, district: farm.district,
    locality: farm.locality }
}

function FarmEditor({ existing, pending, onSave, onCancel }: ProfileFormProps<FarmProfile, FarmInput>) {
  const { t } = useLocale('common')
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
      setErrors({ area: 'profile_invalid_area' })
      form.querySelector<HTMLInputElement>('[name="area"]')?.focus()
      return
    }
    if (crops.length > 12 || crops.some((crop) => crop.length > 50)) {
      setErrors({ current_crops: 'profile_invalid_crops' })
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
      <legend className="sr-only">{t('farm_location_controls')}</legend>
      <LocationSelector heading={t('farm_location_optional')} location={location} onSelect={selectLocation} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">{t('saving_stores_selected_coordinates_in_your_private_profile')}</p>
        {location && <Button variant="outline" size="sm" onClick={() => setLocation(null)}>{t('remove_coordinates')}</Button>}
      </div>
    </fieldset>
    <form aria-label={t('farm_profile_details')} onSubmit={submit} autoComplete="off">
      <fieldset disabled={pending} className="grid min-w-0 gap-4">
        <legend className="sr-only">{t('edit_farm_profile_details')}</legend>
        <div className="profile-sections">
          <ProfileSection title={t('farm_identity_and_location')} icon="pin">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label={t('farm_name')} name="farm_name" defaultValue={existing?.farm_name} required maxLength={100} pattern={'.*\\S.*'} />
              <Input label={t('locality_optional')} name="locality" value={place.locality} maxLength={120}
                onChange={(event) => setPlace({ ...place, locality: event.target.value })} />
              <Input label={t('state_optional')} name="state" value={place.state} maxLength={120}
                onChange={(event) => setPlace({ ...place, state: event.target.value })} />
              <Input label={t('district_optional')} name="district" value={place.district} maxLength={120}
                onChange={(event) => setPlace({ ...place, district: event.target.value })} />
            </div>
          </ProfileSection>
          <ProfileSection title={t('land_area')} icon="area">
            <div className="grid gap-4">
              <Input label={t('land_area')} name="area" type="number" min={0} max={1_000_000_000} step="any"
                defaultValue={existing?.area} required error={errors.area ? t(errors.area) : undefined} onChange={() => setErrors((previous) => ({ ...previous, area: undefined }))} />
              <Select label={t('area_unit')} name="area_unit" defaultValue={existing?.area_unit ?? 'ha'} options={profileOptions(areaUnits)} />
            </div>
          </ProfileSection>
          <ProfileSection title={t('soil_information')} icon="soil" className="profile-full-width">
            <div className="grid gap-4">
              <div className="max-w-sm">
                <Select label={t('soil_type')} name="soil_type" defaultValue={existing?.soil_type ?? ''} options={profileOptions(soilTypes, t('profile_unknown'))} />
              </div>
              <fieldset className="min-w-0 border-t border-line pt-3">
                <legend className="pe-2 text-sm font-bold">{t('measured_soil_values_optional')}</legend>
                <p className="mb-3 text-sm text-muted">{t('use_your_soil_test_results_enter_n_p')}</p>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {measurementFields.map(([name, label, max]) => <Input key={name} name={name} label={t('soil_' + name, { defaultValue: label })} type="number" min={0} max={max}
                    step="any" defaultValue={existing?.soil_measurements[name] ?? ''} />)}
                </div>
              </fieldset>
            </div>
          </ProfileSection>
          <ProfileSection title={t('irrigation')} icon="rain">
            <Select label={t('irrigation_method')} name="irrigation_method" defaultValue={existing?.irrigation_method ?? ''}
              options={profileOptions(irrigationMethods, t('profile_unspecified'))} />
          </ProfileSection>
          <ProfileSection title={t('current_crops_and_growing_season')} icon="crop">
            <div className="grid gap-4">
              <Input label={t('current_crops_optional')} name="current_crops" defaultValue={existing?.current_crops.join(', ')} maxLength={612}
                helperText={t('separate_crop_names_with_commas')} error={errors.current_crops ? t(errors.current_crops) : undefined}
                onChange={() => setErrors((previous) => ({ ...previous, current_crops: undefined }))} />
              <Select label={t('growing_season')} name="growing_season" defaultValue={existing?.growing_season ?? ''}
                options={profileOptions(seasons, t('profile_unspecified'))} />
            </div>
          </ProfileSection>
        </div>
        <SaveActions pending={pending} onCancel={onCancel} />
      </fieldset>
    </form>
  </>
}

export function FarmProfilePage() {
  const { t, locale } = useLocale('common')
  const { clearFarm } = useWeatherLocationSession()
  const displayNumber = new Intl.NumberFormat(locale, { maximumSignificantDigits: 8 })
  return <ProfileWorkspace title={t('farm_profile')} icon="crop" load={getFarm}
    save={async (draft, token, options) => {
      const saved = await saveFarm(draft, token, options)
      if (!saved.coordinates && !options.signal?.aborted) clearFarm()
      return saved
    }}
    remove={async (token, options) => {
      await deleteFarm(token, options)
      if (!options.signal?.aborted) clearFarm()
    }}
    editor={FarmEditor}
    details={(farm) => <>
      <ProfileSection title={t('farm_identity_and_location')} icon="pin">
        <ProfileDetails fields={[
          [t('farm_name'), farm.farm_name], [t('locality'), farm.locality], [t('state'), farm.state], [t('district'), farm.district],
          [t('coordinates'), farm.coordinates ? farm.coordinates.latitude + '°, ' + farm.coordinates.longitude + '°' : null],
        ]} />
      </ProfileSection>
      <ProfileSection title={t('land_area')} icon="area">
        <ProfileDetails fields={[
          [t('saved_area'), displayNumber.format(farm.area) + ' · ' + profileOptionLabel(farm.area_unit, areaUnits[farm.area_unit])],
          [t('normalized_area'), displayNumber.format(farm.area_hectares) + ' ha'],
        ]} />
      </ProfileSection>
      <ProfileSection title={t('soil_information')} icon="soil" className="profile-full-width">
        <ProfileDetails fields={[[ t('soil_type'), farm.soil_type ? profileOptionLabel(farm.soil_type, soilTypes[farm.soil_type]) : null ]]} />
        <h3 className="mt-4 mb-2 border-t border-line pt-4 text-base font-bold">{t('measured_soil_values')}</h3>
        <p className="mb-3 text-sm text-muted">{t('these_readings_come_from_your_soil_test_weather')}</p>
        <ProfileDetails fields={measurementFields.map(([key, label]) => [t('soil_' + key, { defaultValue: label }), farm.soil_measurements[key]])} />
      </ProfileSection>
      <ProfileSection title={t('irrigation')} icon="rain">
        <ProfileDetails fields={[[ t('irrigation_method'), farm.irrigation_method ? profileOptionLabel(farm.irrigation_method, irrigationMethods[farm.irrigation_method]) : null ]]} />
      </ProfileSection>
      <ProfileSection title={t('current_crops_and_growing_season')} icon="crop">
        <ProfileDetails fields={[
          [t('current_crops'), farm.current_crops.join(', ') || null],
          [t('growing_season'), farm.growing_season ? profileOptionLabel(farm.growing_season, seasons[farm.growing_season]) : null],
        ]} />
      </ProfileSection>
    </>} />
}
