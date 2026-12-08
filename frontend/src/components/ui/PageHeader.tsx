import type { ReactNode } from 'react'

type PageHeaderProps = {
  title: string
  description?: string
  action?: ReactNode
}

export function PageHeader({ title, description, action }: PageHeaderProps) {
  return (
    <header className="flex flex-col items-start gap-4 sm:flex-row sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-display font-bold tracking-tight">{title}</h1>
        {description && <p className="mt-3 max-w-md text-lead">{description}</p>}
      </div>
      {action != null && <div className="max-w-full shrink-0">{action}</div>}
    </header>
  )
}
