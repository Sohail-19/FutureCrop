type SpinnerProps = {
  label?: string
  decorative?: boolean
  className?: string
}

export function Spinner({ label = 'Loading…', decorative = false, className = '' }: SpinnerProps) {
  return (
    <span
      className={`inline-flex items-center gap-2 text-sm ${className}`}
      role={decorative ? undefined : 'status'}
      aria-hidden={decorative || undefined}
    >
      <span
        aria-hidden="true"
        className="size-4 shrink-0 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin"
      />
      {!decorative && <span>{label}</span>}
    </span>
  )
}
