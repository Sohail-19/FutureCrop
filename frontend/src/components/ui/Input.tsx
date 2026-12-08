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
  className = '',
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  return (
    <Field id={id} label={label} helperText={helperText} error={error} describedBy={describedBy}>
      {(attributes) => (
        <input
          {...props}
          {...attributes}
          aria-invalid={error ? true : props['aria-invalid']}
          className={`field-control ${className}`}
        />
      )}
    </Field>
  )
}
