import { Link, useLocation } from 'react-router'
import { dashboard } from '../../navigation/modules'
import { Brand } from './Brand'
import { MobileDrawer } from './MobileDrawer'

export function Header({ pageName, onDesktopClose }: { pageName: string; onDesktopClose: () => void }) {
  const { pathname } = useLocation()

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface">
      <div className="mx-auto flex min-h-16 max-w-[82rem] items-center justify-between gap-4 px-4 sm:px-7 lg:px-9">
        <Link to={dashboard.path} className="inline-flex min-h-11 rounded-control text-primary lg:hidden">
          <Brand />
        </Link>
        <p className="hidden text-sm font-semibold text-ink lg:block">{pageName}</p>
        <MobileDrawer key={pathname} onDesktopClose={onDesktopClose} />
      </div>
    </header>
  )
}
