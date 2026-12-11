import { Link, useLocation } from 'react-router'
import { dashboard } from '../../navigation/modules'
import { BackendStatus } from '../shared/BackendStatus'
import { ThemeSelector } from '../ui/ThemeSelector'
import { Brand } from './Brand'
import { MobileDrawer } from './MobileDrawer'

export function Header({ pageName, onDesktopClose }: { pageName: string; onDesktopClose: () => void }) {
  const { pathname } = useLocation()

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface shadow-panel">
      <div className="mx-auto grid max-w-[82rem] grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 px-3 md:gap-x-4 md:px-6 lg:min-h-[4.5rem] lg:grid-cols-[minmax(0,1fr)_auto] lg:px-8">
        <Link to={dashboard.path} className="inline-flex min-h-16 justify-self-start rounded-control text-ink focus-visible:-outline-offset-2 lg:hidden">
          <Brand />
        </Link>
        <div className="col-start-2 row-start-1 lg:ms-3">
          <ThemeSelector />
        </div>
        <div className="col-start-3 row-start-1 justify-self-end lg:hidden">
          <MobileDrawer key={pathname} onDesktopClose={onDesktopClose} />
        </div>
        <div className="col-span-3 row-start-2 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line py-2 lg:col-span-1 lg:col-start-1 lg:row-start-1 lg:border-0">
          <div className="min-w-0">
            <p className="hidden text-[0.6875rem] leading-tight font-semibold text-muted lg:block">Workspace</p>
            <p className="font-heading text-xs font-bold wrap-anywhere text-ink lg:text-base">{pageName}</p>
          </div>
          <BackendStatus className="ms-auto" />
        </div>
      </div>
    </header>
  )
}
