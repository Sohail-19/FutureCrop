import { navigationText } from '../../i18n/navigationText'
import { useLocale } from '../../i18n/useLocale'
import { Link, NavLink } from 'react-router'
import type { MouseEventHandler } from 'react'
import { dashboard, primaryNavigation } from '../../navigation/modules'
import { Icon } from '../Icon'
import { Brand } from './Brand'

export function NavigationLinks({ onSelect }: { onSelect?: MouseEventHandler<HTMLAnchorElement> }) {
  const { t } = useLocale('common')
  return (
    <nav aria-label={t('primary_navigation')}>
      <p className="mb-3 px-2 text-[0.6875rem] font-bold tracking-[0.13em] text-muted uppercase">{t('workspace')}</p>
      <ul className="grid gap-1.5">
        {primaryNavigation.map(({ path, name, icon }) => (
          <li key={path} className="min-w-0">
            <NavLink to={path} end onClick={onSelect}
              className={({ isActive }) => `flex min-h-11 min-w-0 items-center gap-2.5 rounded-control border-s-2 px-3 py-2 text-sm leading-snug font-semibold motion-safe:transition-colors ${
                isActive ? 'border-focus bg-nav-active text-nav-active-ink' : 'border-transparent text-nav-ink hover:bg-nav-hover'
              }`}>
              <Icon name={icon} />
              <span className="min-w-0 wrap-anywhere">{navigationText(path, name)}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function Sidebar() {
  const { t } = useLocale('common')
  return (
    <aside aria-label={t('workspace')} className="workspace-sidebar sticky top-0 hidden h-dvh min-w-0 self-start overflow-y-auto overscroll-contain border-e border-line text-nav-ink lg:block">
      <div className="flex min-h-full flex-col px-3 py-4 xl:px-5">
        <Link to={dashboard.path} className="inline-flex min-h-11 self-start rounded-control px-2 text-ink">
          <Brand />
        </Link>
        <div aria-hidden="true" className="my-4 border-t border-line" />
        <NavigationLinks />
        <div className="mt-auto grid gap-3 pt-6">
          <div className="sidebar-field rounded-panel border border-line" aria-hidden="true">
            <svg viewBox="0 0 216 112" className="block w-full" focusable="false" fill="none">
              <g stroke="currentColor" strokeWidth="1" opacity=".42">
                <path d="M0 93q39-27 108-24t108-24M0 105q49-31 113-27t103-26M20 112q47-25 99-25t97-26M62 112q33-15 68-17t86-25M104 112q13-7 40-11t72-21" />
                <ellipse cx="108" cy="48" rx="55" ry="24" transform="rotate(-17 108 48)" />
                <path d="M31 60h16m123-25h15m-14 6h8" strokeDasharray="2 3" />
              </g>
              <g stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M108 69V49c0-10 7-20 20-26m-20 34c-3-8-11-13-19-14" />
                <path d="M109 45c-2-16 12-24 28-26-2 16-12 26-28 26Zm-1 15c-1-14-10-20-25-20 2 13 11 20 25 20Z" fill="currentColor" fillOpacity=".14" />
              </g>
              <g fill="currentColor"><circle cx="65" cy="66" r="2"/><circle cx="152" cy="29" r="2"/><circle cx="169" cy="54" r="1.5"/></g>
            </svg>
          </div>
          <p className="flex items-center gap-2.5 rounded-control border border-line bg-surface px-3 py-2 text-xs font-semibold text-muted">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
            {t('development_preview')}
          </p>
        </div>
      </div>
    </aside>
  )
}
