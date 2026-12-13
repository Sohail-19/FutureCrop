import { useLocale } from '../../i18n/useLocale'
import type { FormEvent } from 'react'
import { getFarmer, languages, saveFarmer } from '../../api/profiles'
import type { FarmerInput, FarmerProfile } from '../../api/profiles'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { ProfileDetails, ProfileSection, ProfileWorkspace, SaveActions } from './ProfileWorkspace'
import { profileNumber, profileOptionLabel, profileOptions, profileText } from './fields'
import type { ProfileFormProps } from './ProfileWorkspace'

function FarmerForm({ existing, pending, onSave, onCancel }: ProfileFormProps<FarmerProfile, FarmerInput>) {
  const { t } = useLocale('common')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const name = profileText(values, 'full_name')
    const language = values.get('preferred_language')
    if (!name || (language !== 'en' && language !== 'hi')) return
    onSave({
      full_name: name, preferred_language: language,
      state: profileText(values, 'state'), district: profileText(values, 'district'),
      phone: profileText(values, 'phone'), years_farming: profileNumber(values, 'years_farming'),
    })
  }

  return <form onSubmit={submit} aria-label={t('farmer_profile_details')} autoComplete="off">
    <fieldset disabled={pending} className="grid min-w-0 gap-4">
      <legend className="sr-only">{t('edit_farmer_profile_details')}</legend>
      <div className="profile-sections">
        <ProfileSection title={t('personal_information')} icon="account">
          <div className="grid gap-4">
            <Input label={t('full_name')} name="full_name" defaultValue={existing?.full_name} required maxLength={100} pattern={'.*\\S.*'} />
            <Input label={t('phone_optional')} name="phone" type="tel" maxLength={28} defaultValue={existing?.phone ?? ''}
              pattern={'\\+?[0-9][0-9 .\\(\\)\\-]{4,26}[0-9]'} helperText={t('include_the_country_code_if_applicable')} />
          </div>
        </ProfileSection>
        <ProfileSection title={t('location_information')} icon="pin">
          <div className="grid gap-4">
            <Input label={t('state_optional')} name="state" defaultValue={existing?.state ?? ''} maxLength={120} />
            <Input label={t('district_optional')} name="district" defaultValue={existing?.district ?? ''} maxLength={120} />
          </div>
        </ProfileSection>
        <ProfileSection title={t('farming_experience')} icon="crop">
          <Input label={t('years_farming_optional')} name="years_farming" type="number" min={0} max={100}
            defaultValue={existing?.years_farming ?? ''} step={1} />
        </ProfileSection>
        <ProfileSection title={t('language_preference')} icon="language">
          <Select label={t('preferred_language')} name="preferred_language" defaultValue={existing?.preferred_language ?? 'en'}
            options={profileOptions(languages)} />
        </ProfileSection>
      </div>
      <SaveActions pending={pending} onCancel={onCancel} />
    </fieldset>
  </form>
}

export function FarmerProfilePage() {
  const { t } = useLocale('common')
  return <ProfileWorkspace title={t('farmer_profile')} icon="account" load={getFarmer} save={saveFarmer}
    editor={FarmerForm}
    details={(profile) => <>
      <ProfileSection title={t('personal_information')} icon="account">
        <ProfileDetails fields={[[ t('full_name'), profile.full_name ], [ t('phone'), profile.phone ]]} />
      </ProfileSection>
      <ProfileSection title={t('location_information')} icon="pin">
        <ProfileDetails fields={[[ t('state'), profile.state ], [ t('district'), profile.district ]]} />
      </ProfileSection>
      <ProfileSection title={t('farming_experience')} icon="crop">
        <ProfileDetails fields={[[ t('years_farming'), profile.years_farming ]]} />
      </ProfileSection>
      <ProfileSection title={t('language_preference')} icon="language">
        <ProfileDetails fields={[[ t('preferred_language'), profileOptionLabel(profile.preferred_language, languages[profile.preferred_language]) ]]} />
      </ProfileSection>
    </>} />
}
