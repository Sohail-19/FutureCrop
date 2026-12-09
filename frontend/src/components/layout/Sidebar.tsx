import { Link, NavLink } from 'react-router'
import type { MouseEventHandler } from 'react'
import { dashboard, primaryNavigation } from '../../navigation/modules'
import { Icon } from '../Icon'
import { Brand } from './Brand'

export function NavigationLinks({ onSelect }: { onSelect?: MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <nav aria-label="Primary navigation">
      <ul className="grid gap-1.5">
        {primaryNavigation.map(({ path, name, icon }) => (
          <li key={path}>
            <NavLink to={path} end onClick={onSelect}
              className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-control px-3 py-2 text-sm leading-snug font-semibold motion-safe:transition-colors focus-visible:outline-on-primary ${
                isActive ? 'bg-secondary-soft text-primary' : 'text-on-primary hover:bg-primary-hover'
              }`}>
              <Icon name={icon} />
              {name}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function Sidebar() {
  return (
    <aside className="sticky top-0 hidden h-dvh min-w-0 self-start overflow-y-auto overscroll-contain bg-primary text-on-primary lg:block">
      <div className="flex min-h-full flex-col px-4 py-5 xl:px-5">
        <Link to={dashboard.path} className="mb-7 inline-flex min-h-11 self-start rounded-control px-2 focus-visible:outline-on-primary">
          <Brand />
        </Link>
        <NavigationLinks />
        <div className="mt-auto pt-8">
          <p className="flex items-center gap-2.5 border-t border-on-primary/25 px-2 pt-4 text-xs font-semibold text-on-primary">
            <span aria-hidden="true" className="size-2 rounded-full bg-warning-soft" />
            Development preview
          </p>
        </div>
      </div>
    </aside>
  )
}
