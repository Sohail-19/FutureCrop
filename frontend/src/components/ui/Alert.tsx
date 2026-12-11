import type { ComponentPropsWithoutRef } from 'react'
import { Icon } from '../Icon'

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
      className={`flex items-start gap-2.5 rounded-control border-s-4 px-3 py-3 text-sm ${variants[variant]} ${className}`}
    >
      <Icon name={variant} className="mt-0.5 size-4" />
      <div className="min-w-0 wrap-anywhere">
        {heading && <p className="font-semibold">{heading}</p>}
        <div>{children}</div>
      </div>
    </div>
  )
}
