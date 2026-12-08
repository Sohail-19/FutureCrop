import type { ComponentPropsWithoutRef, ReactNode } from 'react'

type CardProps = ComponentPropsWithoutRef<'div'> & {
  header?: ReactNode
  footer?: ReactNode
}

export function Card({ header, children, footer, className = '', ...props }: CardProps) {
  return (
    <div
      {...props}
      className={`min-w-0 rounded-panel border border-line bg-surface shadow-panel ${className}`}
    >
      {header != null && <div className="border-b border-line px-4 py-3 sm:px-5">{header}</div>}
      {children != null && <div className="min-w-0 p-4 sm:p-5">{children}</div>}
      {footer != null && <div className="border-t border-line px-4 py-3 sm:px-5">{footer}</div>}
    </div>
  )
}
