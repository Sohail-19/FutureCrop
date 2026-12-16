import type { MouseEventHandler } from 'react'
import { Link, useLocation } from 'react-router'
import { accountPath } from '../../auth/navigation'
import { SignOutButton } from '../../auth/SignOutButton'
import { useAuth } from '../../auth/useAuth'
import { useLocale } from '../../i18n/useLocale'
import { Icon } from '../Icon'

export function AccountActions({ onSelect, onSignedOut }: {
  onSelect?: MouseEventHandler<HTMLAnchorElement>
  onSignedOut?: () => void
}) {
  const { t } = useLocale('common')
  const { pathname } = useLocation()
  const auth = useAuth()
  const signedIn = auth.status === 'ready' && auth.user !== null
  if (auth.status === 'loading') return null

  return <div className="flex min-w-0 flex-wrap items-start gap-2">
    <Link to={signedIn ? accountPath : '/login'} onClick={onSelect}
      aria-current={signedIn && pathname === accountPath ? 'page' : undefined}
      className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-control border border-control bg-elevated px-2.5 text-sm font-semibold text-action-ink hover:bg-neutral-soft motion-safe:transition-colors">
      <Icon name="account" className="size-4" />{t(signedIn ? 'account' : 'sign_in')}
    </Link>
    {signedIn && <SignOutButton onSignedOut={onSignedOut} />}
  </div>
}
