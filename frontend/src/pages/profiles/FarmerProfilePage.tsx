import type { FormEvent } from 'react'
import { getFarmer, languages, saveFarmer } from '../../api/profiles'
import type { FarmerInput, FarmerProfile } from '../../api/profiles'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { ProfileDetails, ProfileSection, ProfileWorkspace, SaveActions } from './ProfileWorkspace'
import { profileNumber, profileOptions, profileText } from './fields'
import type { ProfileFormProps } from './ProfileWorkspace'

function FarmerForm({ existing, pending, onSave, onCancel }: ProfileFormProps<FarmerProfile, FarmerInput>) {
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

  return <form onSubmit={submit} aria-label="Farmer profile details" autoComplete="off">
    <fieldset disabled={pending} className="grid min-w-0 gap-4">
      <legend className="sr-only">Edit farmer profile details</legend>
      <div className="profile-sections">
        <ProfileSection title="Personal information" icon="account">
          <div className="grid gap-4">
            <Input label="Full name" name="full_name" defaultValue={existing?.full_name} required maxLength={100} pattern={'.*\\S.*'} />
            <Input label="Phone (optional)" name="phone" type="tel" maxLength={28} defaultValue={existing?.phone ?? ''}
              pattern={'\\+?[0-9][0-9 .\\(\\)\\-]{4,26}[0-9]'} helperText="Include the country code if applicable." />
          </div>
        </ProfileSection>
        <ProfileSection title="Location information" icon="pin">
          <div className="grid gap-4">
            <Input label="State (optional)" name="state" defaultValue={existing?.state ?? ''} maxLength={120} />
            <Input label="District (optional)" name="district" defaultValue={existing?.district ?? ''} maxLength={120} />
          </div>
        </ProfileSection>
        <ProfileSection title="Farming experience" icon="crop">
          <Input label="Years farming (optional)" name="years_farming" type="number" min={0} max={100}
            defaultValue={existing?.years_farming ?? ''} step={1} />
        </ProfileSection>
        <ProfileSection title="Language preference" icon="language">
          <Select label="Preferred language" name="preferred_language" defaultValue={existing?.preferred_language ?? 'en'}
            options={profileOptions(languages)} />
        </ProfileSection>
      </div>
      <SaveActions pending={pending} onCancel={onCancel} />
    </fieldset>
  </form>
}

export function FarmerProfilePage() {
  return <ProfileWorkspace title="Farmer profile" icon="account" load={getFarmer} save={saveFarmer}
    editor={FarmerForm}
    details={(profile) => <>
      <ProfileSection title="Personal information" icon="account">
        <ProfileDetails fields={[[ 'Full name', profile.full_name ], [ 'Phone', profile.phone ]]} />
      </ProfileSection>
      <ProfileSection title="Location information" icon="pin">
        <ProfileDetails fields={[[ 'State', profile.state ], [ 'District', profile.district ]]} />
      </ProfileSection>
      <ProfileSection title="Farming experience" icon="crop">
        <ProfileDetails fields={[[ 'Years farming', profile.years_farming ]]} />
      </ProfileSection>
      <ProfileSection title="Language preference" icon="language">
        <ProfileDetails fields={[[ 'Preferred language', languages[profile.preferred_language] ]]} />
      </ProfileSection>
    </>} />
}
