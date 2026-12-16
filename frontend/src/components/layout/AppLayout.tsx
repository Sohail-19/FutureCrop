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
  const { pathname, hash } = useLocation()
  const pageName = navigationText(pathname, privateNavigation.find(({ path }) => matchPath(path, pathname))?.name
    ?? primaryNavigation.find(({ path }) => matchPath(path, pathname))?.name ?? t('page_not_found', { defaultValue: notFoundTitle }))
  const mainRef = useRef<HTMLElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)
  const focusContent = useCallback(() => mainRef.current?.focus({ preventScroll: true }), [])

  useLayoutEffect(() => {
    const previousRestoration = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => { window.history.scrollRestoration = previousRestoration }
  }, [])

  useLayoutEffect(() => {
    const header = headerRef.current
    if (!header) return
    const root = document.documentElement
    const property = '--workspace-header-height'
    function measure() {
      const height = header?.getBoundingClientRect().height ?? 0
      if (height > 0) root.style.setProperty(property, `${Math.ceil(height)}px`)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(header)
    if (!observer) window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', measure)
      root.style.removeProperty(property)
    }
  }, [])

  useLayoutEffect(() => { document.title = `${pageName} | FutureCrop` }, [pageName])

  useLayoutEffect(() => {
    const main = mainRef.current
    const pathChanged = previousPath.current !== pathname
    previousPath.current = pathname
    if (!main) return

    let fragment = ''
    try { fragment = decodeURIComponent(hash.slice(1)) } catch { /* Malformed fragments use normal route focus. */ }
    if (!fragment) {
      if (!pathChanged) return
      window.scrollTo(0, 0)
      focusContent()
      return
    }

    function revealFragment() {
      const target = document.getElementById(fragment)
      if (!(target instanceof HTMLElement) || !main?.contains(target)) return false
      if (document.activeElement === target) return true
      if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) {
        target.setAttribute('tabindex', '-1')
        target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true })
      }
      target.focus({ preventScroll: true })
      target.scrollIntoView?.({ block: 'start' })
      return true
    }

    if (revealFragment()) return
    if (pathChanged) {
      window.scrollTo(0, 0)
      focusContent()
    }
    // A lazy route can commit its heading after the shell has received the URL.
    const initialFocus = document.activeElement
    const observer = new MutationObserver(() => {
      if (document.activeElement !== initialFocus || revealFragment()) observer.disconnect()
    })
    observer.observe(main, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [pathname, hash, focusContent])

  return (
    <div className="workspace-shell min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)]">
      <a href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-control focus:bg-surface focus:px-4 focus:font-semibold focus:text-primary"
        onClick={(event) => { event.preventDefault(); window.scrollTo(0, 0); focusContent() }}>
        {t('skip_to_content')}
      </a>
      <Sidebar />
      <div className="min-w-0">
        <Header ref={headerRef} pageName={pageName} onDesktopClose={focusContent} />
        <main ref={mainRef} id="main-content" tabIndex={-1} aria-label={pageName}
          className="workspace-content min-w-0 pt-5 pb-10 focus-visible:-outline-offset-4 md:pt-6 lg:pt-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
