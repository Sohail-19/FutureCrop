import { useId } from 'react'
import type { ReactNode } from 'react'

type FieldProps = {
  id?: string
  label: string
  helperText?: string
  error?: string
  describedBy?: string
  children: (attributes: { id: string; 'aria-describedby'?: string }) => ReactNode
}

export function Field({ id, label, helperText, error, describedBy, children }: FieldProps) {
  const generatedId = useId()
  const controlId = id ?? generatedId
  const helperId = helperText ? `${controlId}-hint` : undefined
  const errorId = error ? `${controlId}-error` : undefined
  const descriptions = [describedBy, helperId, errorId].filter(Boolean).join(' ')

  return (
    <div className="grid min-w-0 gap-1.5">
      <label className="text-sm font-semibold text-ink" htmlFor={controlId}>{label}</label>
      {children({ id: controlId, 'aria-describedby': descriptions || undefined })}
      {helperText && <p className="text-sm text-muted" id={helperId}>{helperText}</p>}
      {error && <p className="text-sm font-medium text-error-ink" id={errorId}>{error}</p>}
    </div>
  )
}
