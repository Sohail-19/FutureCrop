import type { ComponentPropsWithoutRef } from 'react'
import { Spinner } from './Spinner'

const variants = {
  primary: 'border-transparent bg-primary text-on-primary enabled:hover:bg-primary-hover',
  secondary: 'border-transparent bg-secondary-soft text-action-ink enabled:hover:bg-secondary-hover',
  outline: 'border-control bg-surface text-action-ink enabled:hover:bg-neutral-soft',
  ghost: 'border-transparent text-action-ink enabled:hover:bg-neutral-soft',
  danger: 'border-transparent bg-danger text-on-danger enabled:hover:bg-danger-hover',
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
  loading,
  loadingText = 'Loading…',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || props['aria-busy']}
      className={`ui-button inline-grid place-items-center rounded-control border text-center font-semibold wrap-anywhere disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-surface disabled:text-disabled-ink ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {loading === undefined ? <span className="inline-flex items-center gap-2">{children}</span> : (
        <>
          <span aria-hidden={loading || undefined} className={`col-start-1 row-start-1 inline-flex items-center gap-2 ${loading ? 'invisible' : ''}`}>{children}</span>
          <span aria-hidden={!loading || undefined} className={`col-start-1 row-start-1 inline-flex items-center gap-2 ${loading ? '' : 'invisible'}`}>
            {loading && <Spinner decorative />}
            {!loading && <span className="size-4 shrink-0" />}
            <span>{loadingText}</span>
          </span>
        </>
      )}
    </button>
  )
}
