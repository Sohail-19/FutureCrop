import { Link, NavLink } from 'react-router'
import type { MouseEventHandler } from 'react'
import { dashboard, primaryNavigation } from '../../navigation/modules'
import landscape from '../../assets/illustrations/field-orbit.svg?no-inline'
import { Icon } from '../Icon'
import { Brand } from './Brand'

export function NavigationLinks({ onSelect }: { onSelect?: MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <nav aria-label="Primary navigation">
      <p className="mb-3 px-2 text-[0.6875rem] font-bold tracking-[0.13em] text-muted uppercase">Workspace</p>
      <ul className="grid gap-1.5">
        {primaryNavigation.map(({ path, name, icon }) => (
          <li key={path}>
            <NavLink to={path} end onClick={onSelect}
              className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-control border-s-2 px-3 py-2 text-sm leading-snug font-semibold motion-safe:transition-colors ${
                isActive ? 'border-focus bg-nav-active text-nav-active-ink' : 'border-transparent text-nav-ink hover:bg-nav-hover'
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
    <aside className="workspace-sidebar sticky top-0 hidden h-dvh min-w-0 self-start overflow-y-auto overscroll-contain border-e border-line text-nav-ink lg:block">
      <div className="flex min-h-full flex-col px-4 py-5 xl:px-5">
        <Link to={dashboard.path} className="inline-flex min-h-11 self-start rounded-control px-2 text-ink">
          <Brand />
        </Link>
        <div aria-hidden="true" className="my-5 border-t border-line" />
        <NavigationLinks />
        <div className="mt-auto grid gap-3 pt-6">
          <img src={landscape} width={880} height={480} alt="" className="sidebar-landscape w-full rounded-panel border border-line" />
          <p className="flex items-center gap-2.5 rounded-control border border-line bg-surface px-3 py-2 text-xs font-semibold text-muted">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
            Development preview
          </p>
        </div>
      </div>
    </aside>
  )
}
