import type { ReactNode } from 'react'

type PageHeaderProps = {
  title: string
  description?: string
  action?: ReactNode
}

export function PageHeader({ title, description, action }: PageHeaderProps) {
  return (
    <header className="flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:justify-between">
      <div className="min-w-0 max-w-full sm:flex-[1_1_16rem]">
        <h1 className="font-heading text-display font-bold tracking-tight wrap-anywhere">{title}</h1>
        {description && <p className="mt-3 max-w-md font-sans text-lead wrap-anywhere">{description}</p>}
      </div>
      {action != null && <div className="min-w-0 max-w-full">{action}</div>}
    </header>
  )
}
