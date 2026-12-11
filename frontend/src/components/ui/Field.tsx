import { useId } from 'react'
import type { ReactNode } from 'react'

type FieldProps = {
  id?: string
  label: string
  helperText?: string
  error?: string
  describedBy?: string
  required?: boolean
  children: (attributes: { id: string; 'aria-describedby'?: string }) => ReactNode
}

export function Field({ id, label, helperText, error, describedBy, required, children }: FieldProps) {
  const generatedId = useId()
  const controlId = id ?? generatedId
  const helperId = helperText ? `${controlId}-hint` : undefined
  const errorId = error ? `${controlId}-error` : undefined
  const descriptions = [describedBy, helperId, errorId].filter(Boolean).join(' ')

  return (
    <div className="grid min-w-0 gap-1.5">
      <label className="text-sm font-semibold text-ink wrap-anywhere" htmlFor={controlId}>
        {label}{required && <span aria-hidden="true" className="ms-1 text-error-ink">*</span>}
      </label>
      {children({ id: controlId, 'aria-describedby': descriptions || undefined })}
      {helperText && <p className="text-sm text-muted wrap-anywhere" id={helperId}>{helperText}</p>}
      {error && <p className="text-sm font-medium text-error-ink wrap-anywhere" id={errorId}>{error}</p>}
    </div>
  )
}
