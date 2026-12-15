import type { RuleField } from '../../api/schemes'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { eligibilityAreaUnits as units, stateOptions } from './profileFacts'
import type { Draft, DraftField } from './profileFacts'

const tenure = ['owner', 'tenant', 'oral-lessee', 'sharecropper', 'other']
const categories = ['small', 'marginal', 'farmer-self-help-group', 'farmer-joint-liability-group', 'other']

export function EligibilityField({ field, draft, errorKey, onEdit }: {
  field: RuleField; draft: Draft; errorKey?: string; onEdit: (field: DraftField, value: string) => void
}) {
  const { t, language } = useLocale('schemes')
  const value = draft[field]?.value ?? ''
  const origin = draft[field]?.origin
  const error = errorKey ? t(errorKey) : undefined
  const helper = ['age_years', 'landholding_hectares', 'income_taxpayer', 'land_tenure', 'crop', 'scheme_participation'].includes(field)
    ? t('help_' + field) : undefined
  const label = t('field_' + field)
  const element = (() => {
    switch (field) {
      case 'farm_state':
      case 'residence_state':
        return <Select label={label} value={value} onChange={(event) => onEdit(field, event.target.value)}
          options={[{ value: '', label: t('unknown') }, ...stateOptions.map(([value, en, hi]) => ({ value, label: language === 'hi' ? hi : en }))]} />
      case 'land_tenure':
      case 'farmer_category':
        return <Select label={label} helperText={helper} value={value} onChange={(event) => onEdit(field, event.target.value)}
          options={[{ value: '', label: t('unknown') }, ...(field === 'land_tenure' ? tenure : categories)
            .map((value) => ({ value, label: t('option_' + value) }))]} />
      case 'income_taxpayer':
      case 'irrigation_available':
        return <Select label={label} helperText={helper} value={value} onChange={(event) => onEdit(field, event.target.value)}
          options={[{ value: '', label: t('unknown') }, { value: 'yes', label: t('yes') }, { value: 'no', label: t('no') },
            { value: 'prefer_not', label: t('prefer_not') }]} />
      case 'landholding_hectares':
        return <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)] gap-2">
          <Input label={label} helperText={helper} error={error} value={value} inputMode="decimal" maxLength={19}
            onChange={(event) => onEdit(field, event.target.value)} />
          <Select label={t('field_land_unit')} value={draft.area_unit?.value ?? 'ha'}
            options={units.map((unit) => ({ value: unit, label: t('unit_' + unit) }))}
            onChange={(event) => onEdit('area_unit', event.target.value)} />
        </div>
      default:
        return <Input label={label} helperText={helper} error={error} value={value}
          maxLength={field === 'age_years' ? 3 : 240} inputMode={field === 'age_years' ? 'numeric' : 'text'}
          onChange={(event) => onEdit(field, event.target.value)} />
    }
  })()
  return <div className={field === 'income_taxpayer' ? 'min-w-0 sm:col-span-2' : 'min-w-0'} key={field}>
    {element}
    {origin && <p className="mt-1 text-xs font-semibold text-muted">{t(origin === 'profile' ? 'profile_origin' : 'manual_origin')}</p>}
  </div>
}

