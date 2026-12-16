import { useLayoutEffect, useState } from 'react'
import type { Ref } from 'react'
import { useLocale } from '../../i18n/useLocale'
import { Link, useLocation } from 'react-router'
import { getReadiness } from '../../api/system'
import { useApiRequest } from '../../hooks/useApiRequest'
import { dashboard } from '../../navigation/modules'
import { BackendStatus } from '../shared/BackendStatus'
import { ThemeToggle } from '../ui/ThemeToggle'
import { LanguageToggle } from '../ui/LanguageToggle'
import { AccountActions } from './AccountActions'
import { Brand } from './Brand'
import { MobileDrawer } from './MobileDrawer'

const desktopQuery = '(min-width: 64rem)'

export function Header({ pageName, onDesktopClose, ref }: { pageName: string; onDesktopClose: () => void; ref: Ref<HTMLElement> }) {
  const { t } = useLocale('common')
  const { pathname, hash } = useLocation()
  const readiness = useApiRequest(getReadiness)
  const [desktop] = useState(() => window.matchMedia(desktopQuery))
  const [wide, setWide] = useState(desktop.matches)

  useLayoutEffect(() => {
    const synchronize = () => setWide(desktop.matches)
    synchronize()
    desktop.addEventListener('change', synchronize)
    return () => desktop.removeEventListener('change', synchronize)
  }, [desktop])

  const preferences = <div className="flex min-w-0 flex-wrap items-center gap-2">
    <LanguageToggle />
    <ThemeToggle />
  </div>
  return (
    <header ref={ref} aria-label={t('workspace')} className="sticky top-0 z-20 border-b border-line bg-surface shadow-panel">
      <div className="workspace-content grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 py-1.5 lg:min-h-[4.5rem] lg:grid-cols-[minmax(9rem,1fr)_minmax(0,max-content)] lg:gap-4 lg:py-2">
        {!wide && <Link to={dashboard.path} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-ink focus-visible:-outline-offset-2">
          <Brand compact />
        </Link>}
        <div className="min-w-0">
          <p className="hidden text-[0.6875rem] leading-tight font-semibold text-muted lg:block">{t('workspace')}</p>
          <p className="font-heading text-sm leading-snug font-bold wrap-anywhere text-ink lg:text-base" data-workspace-title>{pageName}</p>
        </div>
        {wide ? <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <BackendStatus request={readiness} />
          <AccountActions />
          {preferences}
        </div> : <MobileDrawer key={pathname + hash} desktop={desktop} onDesktopClose={onDesktopClose}>
          <div>
            <p className="mb-2 text-sm font-semibold text-nav-ink">{t('display_preferences')}</p>
            {preferences}
          </div>
          <BackendStatus request={readiness} />
        </MobileDrawer>}
      </div>
    </header>
  )
}
