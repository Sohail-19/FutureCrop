import { Link, useLocation } from 'react-router'
import { dashboard } from '../../navigation/modules'
import { BackendStatus } from '../shared/BackendStatus'
import { ThemeSelector } from '../ui/ThemeSelector'
import { Brand } from './Brand'
import { MobileDrawer } from './MobileDrawer'

export function Header({ pageName, onDesktopClose }: { pageName: string; onDesktopClose: () => void }) {
  const { pathname } = useLocation()

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface">
      <div className="mx-auto grid max-w-[82rem] grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 px-3 sm:gap-x-4 sm:px-7 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,auto)_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,auto)] lg:px-9">
        <Link to={dashboard.path} className="inline-flex min-h-16 justify-self-start rounded-control text-primary focus-visible:-outline-offset-2 lg:hidden">
          <Brand />
        </Link>
        <p className="hidden text-sm font-semibold text-ink lg:block">{pageName}</p>
        <div className="col-start-2 row-start-1">
          <ThemeSelector />
        </div>
        <div className="justify-self-end md:col-start-4 md:row-start-1 lg:hidden">
          <MobileDrawer key={pathname} onDesktopClose={onDesktopClose} />
        </div>
        <BackendStatus className="col-span-3 min-h-10 border-t border-line py-1.5 md:col-span-1 md:col-start-3 md:row-start-1 md:min-h-16 md:border-0 md:py-2" />
      </div>
    </header>
  )
}
