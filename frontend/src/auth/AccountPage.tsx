import { useLocale } from '../i18n/useLocale'
import { useCallback } from 'react'
import { Link, useOutletContext } from 'react-router'
import { getAuthenticatedIdentity } from '../api/auth'
import type { ReadOptions } from '../api/client'
import { ApiErrorReference, ApiErrorState } from '../components/shared/ApiErrorState'
import { Icon } from '../components/Icon'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { Spinner } from '../components/ui/Spinner'
import { UseSystemAppearance } from '../components/ui/ThemeToggle'
import { useApiRequest } from '../hooks/useApiRequest'
import { SignOutButton } from './SignOutButton'
import { farmProfilePath, profilePath } from './navigation'
import type { AuthUser } from './useAuth'

function AccountIdentity({ user }: { user: AuthUser }) {
  const { t } = useLocale('common')
  const request = useCallback((options: ReadOptions) => getAuthenticatedIdentity(() => user.getIdToken(), options), [user])
  const { state, retry } = useApiRequest(request)
  if (state.status === 'loading') return <Spinner label={t('verifying_your_account')} />
  if (state.status === 'error') {
    if (state.error.status === 401 || state.error.code === 'AUTHENTICATION_ERROR') {
      return (
        <Alert heading={t('session_could_not_be_verified')} variant="warning" announcement="polite">
          {t('sign_out_and_sign_in_again')}
          <ApiErrorReference error={state.error} />
        </Alert>
      )
    }
    return <ApiErrorState heading={t('account_identity_unavailable')} error={state.error} onRetry={retry} retryLabel={t('retry_verification')} />
  }
  const { uid, email, email_verified: verified } = state.data
  return <dl className="grid gap-4 text-sm sm:grid-cols-2">
    <div className="min-w-0"><dt className="text-muted">{t('email_address')}</dt><dd className="mt-1 font-semibold wrap-anywhere">{email ?? t('common_unavailable')}</dd></div>
    <div className="min-w-0"><dt className="mb-1 text-muted">{t('email_verification')}</dt>
      <dd><Badge variant={email ? (verified ? 'success' : 'warning') : 'neutral'}>{email ? (verified ? t('verified') : t('unverified')) : t('common_unavailable')}</Badge></dd>
    </div>
    <div className="min-w-0 sm:col-span-2"><dt className="text-muted">{t('account_id')}</dt><dd className="mt-1 font-semibold wrap-anywhere">{uid}</dd></div>
  </dl>
}

export function AccountPage() {
  const { t } = useLocale('common')
  const user = useOutletContext<AuthUser>()
  const destinations = [
    { path: profilePath, title: t('farmer_profile'), icon: 'account', description: t('account_farmer_description') },
    { path: farmProfilePath, title: t('farm_profile'), icon: 'crop', description: t('account_farm_description') },
  ] as const
  return <div className="grid max-w-5xl gap-4">
    <Card surface="glass" className="border-t-2">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="domain-mark grid size-12 shrink-0 place-items-center rounded-control" data-domain="crop"><Icon name="lock" /></span>
          <h1 className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">{t('account')}</h1>
        </div>
        <SignOutButton />
      </div>
    </Card>
    <Card header={<h2 className="text-lg font-bold">{t('account_identity')}</h2>}>
      <AccountIdentity user={user} />
    </Card>
    <Card header={<h2 className="text-lg font-bold">{t('appearance')}</h2>}>
      <UseSystemAppearance />
    </Card>
    <nav aria-label={t('private_profiles')} className="grid gap-3 sm:grid-cols-2">
      {destinations.map(({ path, title, icon, description }) => (
        <Link className="interactive-card flex min-w-0 items-start gap-3 rounded-panel border p-4 sm:p-5" key={path} to={path}
          aria-label={title}>
          <span className="domain-mark grid size-10 shrink-0 place-items-center rounded-control" data-domain="crop"><Icon name={icon} /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-heading text-lg font-bold">{title}</span>
            <span className="mt-1 block text-sm text-muted">{description}</span>
          </span>
          <Icon name="forward" className="mt-1 size-4 text-action-ink" />
        </Link>
      ))}
    </nav>
  </div>
}
