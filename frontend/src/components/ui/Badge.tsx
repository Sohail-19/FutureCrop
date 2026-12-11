import type { ComponentPropsWithoutRef } from 'react'

const variants = {
  neutral: 'bg-neutral-soft text-neutral-ink',
  success: 'bg-success-soft text-success-ink',
  warning: 'bg-warning-soft text-warning-ink',
  error: 'bg-error-soft text-error-ink',
  info: 'bg-info-soft text-info-ink',
}

type BadgeProps = ComponentPropsWithoutRef<'span'> & {
  variant?: keyof typeof variants
}

export function Badge({ children, variant = 'neutral', className = '', ...props }: BadgeProps) {
  return (
    <span
      {...props}
      className={`inline-flex max-w-full rounded-full px-2.5 py-1 text-xs font-semibold wrap-anywhere ring-1 ring-current/20 ring-inset ${variants[variant]} ${className}`}
    >
      {children}
    </span>
  )
}
