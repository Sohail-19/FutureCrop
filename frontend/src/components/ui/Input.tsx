import type { ComponentPropsWithRef, ReactNode } from 'react'
import { Field } from './Field'

type InputProps = ComponentPropsWithRef<'input'> & {
  label: string
  helperText?: string
  error?: string
  endControl?: ReactNode
}

export function Input({
  id,
  label,
  helperText,
  error,
  endControl,
  required,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  return (
    <Field id={id} label={label} helperText={helperText} error={error} describedBy={describedBy} required={required}>
      {(attributes) => {
        const input = <input
          {...props}
          {...attributes}
          required={required}
          aria-invalid={error ? true : props['aria-invalid']}
          className={`field-control ${endControl ? 'pe-14' : ''} ${className}`}
        />
        return endControl ? <div className="relative">
          {input}
          <div className="absolute end-0 top-0">{endControl}</div>
        </div> : input
      }}
    </Field>
  )
}
