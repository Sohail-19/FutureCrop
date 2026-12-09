import { Link, useLocation } from 'react-router'
import { dashboard } from '../../navigation/modules'
import { BackendStatus } from '../shared/BackendStatus'
import { Brand } from './Brand'
import { MobileDrawer } from './MobileDrawer'

export function Header({ pageName, onDesktopClose }: { pageName: string; onDesktopClose: () => void }) {
  const { pathname } = useLocation()

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface">
      <div className="mx-auto grid max-w-[82rem] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-x-4 sm:px-7 lg:grid-cols-[minmax(0,1fr)_auto] lg:px-9">
        <Link to={dashboard.path} className="inline-flex min-h-16 justify-self-start rounded-control text-primary focus-visible:-outline-offset-2 lg:hidden">
          <Brand />
        </Link>
        <p className="hidden text-sm font-semibold text-ink lg:block">{pageName}</p>
        <div className="justify-self-end sm:col-start-3 sm:row-start-1 lg:hidden">
          <MobileDrawer key={pathname} onDesktopClose={onDesktopClose} />
        </div>
        <BackendStatus className="col-span-2 min-h-10 border-t border-line py-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:min-h-16 sm:border-0 sm:py-2" />
      </div>
    </header>
  )
}
