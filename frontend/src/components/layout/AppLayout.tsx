import { navigationText } from '../../i18n/navigationText'
import { useLocale } from '../../i18n/useLocale'
import { useCallback, useLayoutEffect, useRef } from 'react'
import { matchPath, Outlet, useLocation } from 'react-router'
import { privateNavigation } from '../../auth/navigation'
import { notFoundTitle, primaryNavigation } from '../../navigation/modules'
import { Header } from './Header'
import { Sidebar } from './Sidebar'

export function AppLayout() {
  const { t } = useLocale('common')
  const { pathname } = useLocation()
  const pageName = navigationText(pathname, privateNavigation.find(({ path }) => matchPath(path, pathname))?.name
    ?? primaryNavigation.find(({ path }) => matchPath(path, pathname))?.name ?? t('page_not_found', { defaultValue: notFoundTitle }))
  const mainRef = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)
  const focusContent = useCallback(() => mainRef.current?.focus({ preventScroll: true }), [])

  useLayoutEffect(() => {
    const previousRestoration = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => { window.history.scrollRestoration = previousRestoration }
  }, [])

  useLayoutEffect(() => {
    document.title = `${pageName} | FutureCrop`
    if (previousPath.current !== pathname) {
      previousPath.current = pathname
      window.scrollTo(0, 0)
      focusContent()
    }
  }, [pathname, pageName, focusContent])

  return (
    <div className="workspace-shell min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)]">
      <a href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-control focus:bg-surface focus:px-4 focus:font-semibold focus:text-primary"
        onClick={(event) => { event.preventDefault(); window.scrollTo(0, 0); focusContent() }}>
        {t('skip_to_content')}
      </a>
      <Sidebar />
      <div className="min-w-0">
        <Header pageName={pageName} onDesktopClose={focusContent} />
        <main ref={mainRef} id="main-content" tabIndex={-1} aria-label={pageName}
          className="mx-auto max-w-[82rem] px-4 pt-5 pb-10 focus-visible:-outline-offset-4 md:px-6 md:pt-6 lg:px-8 lg:pt-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
