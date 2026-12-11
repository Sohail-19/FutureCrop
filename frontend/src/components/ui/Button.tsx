import type { ComponentPropsWithoutRef } from 'react'
import { Spinner } from './Spinner'

const variants = {
  primary: 'border-transparent bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'border-transparent bg-secondary-soft text-action-ink hover:bg-secondary-hover',
  outline: 'border-control bg-surface text-action-ink hover:bg-neutral-soft',
  ghost: 'border-transparent text-action-ink hover:bg-neutral-soft',
  danger: 'border-transparent bg-danger text-on-danger hover:bg-danger-hover',
}

const sizes = {
  sm: 'min-h-11 px-3 py-2 text-sm',
  md: 'min-h-11 px-4 py-2 text-base',
  lg: 'min-h-13 px-5 py-3 text-base',
}

type ButtonProps = ComponentPropsWithoutRef<'button'> & {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
  loading?: boolean
  loadingText?: string
}

export function Button({
  children,
  className = '',
  variant = 'primary',
  size = 'md',
  type = 'button',
  disabled,
  loading = false,
  loadingText = 'Loading…',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || props['aria-busy']}
      className={`inline-flex items-center justify-center gap-2 rounded-control border font-semibold motion-safe:transition-colors motion-safe:ease-control disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-surface disabled:text-disabled-ink ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {loading && <Spinner decorative />}
      {loading ? loadingText : children}
    </button>
  )
}
