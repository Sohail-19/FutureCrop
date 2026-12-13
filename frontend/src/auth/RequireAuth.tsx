import { useLocale } from '../i18n/useLocale'
import { Navigate, Outlet, useLocation } from 'react-router'
import { Alert } from '../components/ui/Alert'
import { Spinner } from '../components/ui/Spinner'
import { useAuth } from './useAuth'

import { authSetupMessage } from './navigation'

export function RequireAuth() {
  const { t } = useLocale('common')
  const auth = useAuth()
  const { pathname } = useLocation()
  if (auth.status === 'loading') return <Spinner label={t('restoring_your_session')} />
  if (auth.status === 'unconfigured') return <Alert heading={t('authentication_unavailable')}>{t(authSetupMessage)}</Alert>
  if (auth.status === 'unavailable') return <Alert heading={t('authentication_unavailable')}>{t('reload_the_page_or_contact_the_project_owner')}</Alert>
  if (auth.status !== 'ready' || !auth.user) return <Navigate to="/login" replace state={{ returnTo: pathname }} />
  return <Outlet key={auth.user.uid} context={auth.user} />
}
