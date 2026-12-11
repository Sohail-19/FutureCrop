import type { ComponentPropsWithoutRef, ReactNode } from 'react'

const surfaces = {
  standard: 'border-line bg-surface shadow-panel',
  glass: 'glass-surface',
  elevated: 'border-line bg-elevated elevated-surface',
}

type CardProps = ComponentPropsWithoutRef<'div'> & {
  header?: ReactNode
  footer?: ReactNode
  surface?: keyof typeof surfaces
}

export function Card({ header, children, footer, surface = 'standard', className = '', ...props }: CardProps) {
  return (
    <div
      {...props}
      className={`min-w-0 rounded-panel border text-ink ${surfaces[surface]} ${className}`}
    >
      {header != null && <div className="border-b border-line px-4 py-3 sm:px-5">{header}</div>}
      {children != null && <div className="min-w-0 p-4 sm:p-5">{children}</div>}
      {footer != null && <div className="border-t border-line px-4 py-3 sm:px-5">{footer}</div>}
    </div>
  )
}
