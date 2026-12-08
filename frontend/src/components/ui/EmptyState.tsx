import type { ReactNode } from 'react'

type EmptyStateProps = {
  heading: string
  description: string
  action?: ReactNode
  visual?: ReactNode
}

export function EmptyState({ heading, description, action, visual }: EmptyStateProps) {
  return (
    <div className="grid justify-items-center gap-2 rounded-panel border border-dashed border-line px-4 py-6 text-center">
      {visual != null && <div aria-hidden="true">{visual}</div>}
      <h3 className="text-lg font-semibold">{heading}</h3>
      <p className="max-w-sm text-sm text-muted">{description}</p>
      {action != null && <div className="mt-2">{action}</div>}
    </div>
  )
}
