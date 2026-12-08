import type { ComponentPropsWithRef } from 'react'
import { Field } from './Field'

type SelectProps = Omit<ComponentPropsWithRef<'select'>, 'children'> & {
  label: string
  options: readonly { value: string; label: string; disabled?: boolean }[]
  helperText?: string
  error?: string
}

export function Select({
  id,
  label,
  options,
  helperText,
  error,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: SelectProps) {
  return (
    <Field id={id} label={label} helperText={helperText} error={error} describedBy={describedBy}>
      {(attributes) => (
        <select
          {...props}
          {...attributes}
          aria-invalid={error ? true : props['aria-invalid']}
          className={`field-control ${className}`}
        >
          {options.map(({ value, label, disabled }) => (
            <option key={value} value={value} disabled={disabled}>{label}</option>
          ))}
        </select>
      )}
    </Field>
  )
}
