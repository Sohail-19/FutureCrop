import type { ComponentPropsWithRef } from 'react'
import { Field } from './Field'

type InputProps = ComponentPropsWithRef<'input'> & {
  label: string
  helperText?: string
  error?: string
}

export function Input({
  id,
  label,
  helperText,
  error,
  required,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  return (
    <Field id={id} label={label} helperText={helperText} error={error} describedBy={describedBy} required={required}>
      {(attributes) => (
        <input
          {...props}
          {...attributes}
          required={required}
          aria-invalid={error ? true : props['aria-invalid']}
          className={`field-control ${className}`}
        />
      )}
    </Field>
  )
}
