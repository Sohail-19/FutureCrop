export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 font-heading text-base font-bold tracking-tight sm:gap-2.5 sm:text-lg">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-secondary-soft sm:size-9" aria-hidden="true">
        <span className="brand-mark size-6" />
      </span>
      <span className={compact ? 'max-[374px]:sr-only' : undefined}>FutureCrop</span>
    </span>
  )
}
