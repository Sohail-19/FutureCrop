import type { FormEvent } from 'react'
import { getFarmer, languages, saveFarmer } from '../../api/profiles'
import type { FarmerInput, FarmerProfile } from '../../api/profiles'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { ProfileDetails, ProfileWorkspace, SaveActions } from './ProfileWorkspace'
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

  return <Card>
    <form onSubmit={submit} aria-label="Farmer profile details" autoComplete="off">
      <fieldset disabled={pending} className="grid gap-4">
        <legend className="mb-4 text-lg font-bold">Farmer details</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name" name="full_name" defaultValue={existing?.full_name} required maxLength={100} pattern={'.*\\S.*'} />
          <Select label="Preferred language" name="preferred_language" defaultValue={existing?.preferred_language ?? 'en'}
            options={profileOptions(languages)} />
          <Input label="State (optional)" name="state" defaultValue={existing?.state ?? ''} maxLength={120} />
          <Input label="District (optional)" name="district" defaultValue={existing?.district ?? ''} maxLength={120} />
          <Input label="Phone (optional)" name="phone" type="tel" maxLength={28} defaultValue={existing?.phone ?? ''}
            pattern={'\\+?[0-9][0-9 .\\(\\)\\-]{4,26}[0-9]'} helperText="Include the country code if applicable." />
          <Input label="Years farming (optional)" name="years_farming" type="number" min={0} max={100}
            defaultValue={existing?.years_farming ?? ''} step={1} />
        </div>
        <p className="text-sm text-muted">Your sign-in email is managed through Firebase Authentication.</p>
        <SaveActions pending={pending} onCancel={onCancel} />
      </fieldset>
    </form>
  </Card>
}

export function FarmerProfilePage() {
  return <ProfileWorkspace title="Farmer profile" load={getFarmer} save={saveFarmer}
    editor={FarmerForm}
    details={(profile) => <ProfileDetails fields={[
      ['Full name', profile.full_name], ['Preferred language', languages[profile.preferred_language]],
      ['State', profile.state], ['District', profile.district], ['Phone', profile.phone], ['Years farming', profile.years_farming],
    ]} />} />
}
