export function profileText(values: FormData, field: string) {
  return String(values.get(field) ?? '').trim() || null
}

export function profileNumber(values: FormData, field: string) {
  const value = profileText(values, field)
  return value === null ? null : Number(value)
}

export function profileOptions(values: Record<string, string>, empty?: string) {
  const options = Object.entries(values).map(([value, label]) => ({ value, label }))
  return empty ? [{ value: '', label: empty }, ...options] : options
}
