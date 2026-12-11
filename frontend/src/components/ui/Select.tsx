import type { ComponentPropsWithRef } from 'react'
import { Field } from './Field'
import { Icon } from '../Icon'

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
  required,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: SelectProps) {
  const dropdown = !props.multiple && (props.size ?? 1) <= 1
  return (
    <Field id={id} label={label} helperText={helperText} error={error} describedBy={describedBy} required={required}>
      {(attributes) => (
        <div className="relative">
          <select
            {...props}
            {...attributes}
            required={required}
            aria-invalid={error ? true : props['aria-invalid']}
            className={`field-control ${dropdown ? 'appearance-none pe-9' : ''} ${className}`}
          >
            {options.map(({ value, label, disabled }) => (
              <option key={value} value={value} disabled={disabled}>{label}</option>
            ))}
          </select>
          {dropdown && <Icon name="chevronDown" className={`pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 ${props.disabled ? 'text-disabled-ink' : 'text-muted'}`} />}
        </div>
      )}
    </Field>
  )
}
