import { useLocale } from '../../i18n/useLocale'
import { useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { Icon } from '../Icon'
import { Brand } from './Brand'
import { NavigationLinks } from './Sidebar'

const desktopBreakpoint = '(min-width: 64rem)'

export function MobileDrawer({ onDesktopClose }: { onDesktopClose: () => void }) {
  const { t } = useLocale('common')
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (!open) return

    const dialog = dialogRef.current
    const root = document.documentElement
    const previousOverflow = root.style.overflow
    const desktop = window.matchMedia(desktopBreakpoint)
    root.style.overflow = 'hidden'

    function closeAtDesktop() {
      if (!desktop.matches) return
      dialog?.close()
      setOpen(false)
      onDesktopClose()
    }

    desktop.addEventListener('change', closeAtDesktop)
    return () => {
      desktop.removeEventListener('change', closeAtDesktop)
      root.style.overflow = previousOverflow
      dialog?.close()
    }
  }, [open, onDesktopClose])

  function showDrawer() {
    const dialog = dialogRef.current
    if (!dialog || dialog.open || window.matchMedia(desktopBreakpoint).matches) return
    dialog.showModal()
    closeRef.current?.focus()
    setOpen(true)
  }

  function dismiss() {
    dialogRef.current?.close()
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }

  function selectLink(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) dismiss()
  }

  function containFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab') return
    const links = event.currentTarget.querySelectorAll<HTMLAnchorElement>('nav a[href]')
    const first = closeRef.current
    const last = links.item(links.length - 1)
    const active = document.activeElement
    if (event.shiftKey && active === first && last) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last && first) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="lg:hidden">
      <button ref={triggerRef} type="button" onClick={showDrawer} aria-label={t('open_navigation')}
        aria-haspopup="dialog" aria-expanded={open} aria-controls="mobile-navigation"
        className="flex size-11 items-center justify-center rounded-control border border-control text-action-ink hover:bg-neutral-soft motion-safe:transition-colors">
        <Icon name="menu" />
      </button>
      <dialog ref={dialogRef} id="mobile-navigation" aria-labelledby="mobile-navigation-title"
        className="workspace-drawer fixed inset-y-0 start-0 end-auto m-0 h-dvh max-h-dvh w-[min(20rem,87.5vw)] max-w-none overflow-y-auto overscroll-contain rounded-e-panel border-e border-line p-0 text-nav-ink shadow-panel backdrop:bg-scrim"
        onCancel={(event) => { event.preventDefault(); dismiss() }}
        onClose={() => setOpen(dialogRef.current?.open ?? false)}
        onClick={(event) => { if (event.target === event.currentTarget) dismiss() }}
        onKeyDown={containFocus}>
        <div className="flex min-h-full flex-col gap-6 px-4 py-5">
          <div className="flex items-center justify-between gap-2 border-b border-line px-1 pb-4">
            <h2 id="mobile-navigation-title" className="sr-only">{t('navigation')}</h2>
            <Brand />
            <button ref={closeRef} type="button" onClick={dismiss} aria-label={t('close_navigation')}
              className="flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-nav-hover motion-safe:transition-colors">
              <Icon name="close" />
            </button>
          </div>
          <NavigationLinks onSelect={selectLink} />
        </div>
      </dialog>
    </div>
  )
}
