import type { ReactNode } from 'react'

type EmptyStateProps = {
  heading: string
  description: string
  action?: ReactNode
  visual?: ReactNode
}

export function EmptyState({ heading, description, action, visual }: EmptyStateProps) {
  return (
    <div className="grid min-w-0 justify-items-center gap-2 rounded-panel border border-dashed border-line bg-neutral-soft px-4 py-6 text-center">
      {visual != null && <div aria-hidden="true" className="mb-1 grid size-11 place-items-center rounded-control bg-secondary-soft text-action-ink">{visual}</div>}
      <h3 className="max-w-full text-lg font-semibold wrap-anywhere">{heading}</h3>
      <p className="max-w-full text-sm leading-relaxed wrap-anywhere text-muted">{description}</p>
      {action != null && <div className="mt-2">{action}</div>}
    </div>
  )
}
