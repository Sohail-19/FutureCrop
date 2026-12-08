import type { ComponentPropsWithoutRef } from 'react'

const variants = {
  info: 'border-info-ink bg-info-soft text-info-ink',
  success: 'border-success-ink bg-success-soft text-success-ink',
  warning: 'border-warning-ink bg-warning-soft text-warning-ink',
  error: 'border-error-ink bg-error-soft text-error-ink',
}

type AlertProps = ComponentPropsWithoutRef<'div'> & {
  heading?: string
  variant?: keyof typeof variants
  announcement?: 'polite' | 'assertive'
}

export function Alert({
  heading,
  variant = 'info',
  announcement,
  children,
  className = '',
  ...props
}: AlertProps) {
  const role = announcement === 'assertive' ? 'alert' : announcement === 'polite' ? 'status' : props.role

  return (
    <div
      {...props}
      role={role}
      className={`rounded-control border-s-4 px-3 py-3 text-sm ${variants[variant]} ${className}`}
    >
      {heading && <p className="font-semibold">{heading}</p>}
      <div>{children}</div>
    </div>
  )
}
