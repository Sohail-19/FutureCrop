import { i18n } from '../../i18n'

export function profileText(values: FormData, field: string) {
  return String(values.get(field) ?? '').trim() || null
}

export function profileNumber(values: FormData, field: string) {
  const value = profileText(values, field)
  return value === null ? null : Number(value)
}

export function profileOptionLabel(value: string, english: string) {
  return i18n.t('profile_value_' + value, { defaultValue: english })
}

export function profileOptions(values: Record<string, string>, empty?: string) {
  const options = Object.entries(values).map(([value, label]) => ({ value, label: profileOptionLabel(value, label) }))
  return empty ? [{ value: '', label: empty }, ...options] : options
}
