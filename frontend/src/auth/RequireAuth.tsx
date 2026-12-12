import { Navigate, Outlet, useLocation } from 'react-router'
import { Alert } from '../components/ui/Alert'
import { Spinner } from '../components/ui/Spinner'
import { useAuth } from './useAuth'

import { authSetupMessage } from './navigation'

export function RequireAuth() {
  const auth = useAuth()
  const { pathname } = useLocation()
  if (auth.status === 'loading') return <Spinner label="Restoring your session…" />
  if (auth.status === 'unconfigured') return <Alert heading="Authentication unavailable">{authSetupMessage}</Alert>
  if (auth.status === 'unavailable') return <Alert heading="Authentication unavailable">Reload the page or contact the project owner.</Alert>
  if (auth.status !== 'ready' || !auth.user) return <Navigate to="/login" replace state={{ returnTo: pathname }} />
  return <Outlet key={auth.user.uid} context={auth.user} />
}
