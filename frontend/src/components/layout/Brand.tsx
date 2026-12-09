import { Icon } from '../Icon'

export function Brand() {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5 text-lg font-bold tracking-tight">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-secondary-soft text-primary">
        <Icon name="brand" className="size-6" />
      </span>
      FutureCrop
    </span>
  )
}
