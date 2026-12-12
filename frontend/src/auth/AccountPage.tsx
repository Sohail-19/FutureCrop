import { useCallback } from 'react'
import { Link } from 'react-router'
import { getAuthenticatedIdentity } from '../api/auth'
import type { ReadOptions } from '../api/client'
import { ApiErrorReference, ApiErrorState } from '../components/shared/ApiErrorState'
import { Alert } from '../components/ui/Alert'
import { Card } from '../components/ui/Card'
import { Spinner } from '../components/ui/Spinner'
import { useApiRequest } from '../hooks/useApiRequest'
import { SignOutButton } from './SignOutButton'
import { farmProfilePath, profilePath } from './navigation'
import { useAuth } from './useAuth'
import type { AuthUser } from './useAuth'

function AccountIdentity({ user }: { user: AuthUser }) {
  const request = useCallback((options: ReadOptions) => getAuthenticatedIdentity(() => user.getIdToken(), options), [user])
  const { state, retry } = useApiRequest(request)
  if (state.status === 'loading') return <Spinner label="Verifying your account…" />
  if (state.status === 'error') {
    if (state.error.status === 401 || state.error.code === 'AUTHENTICATION_ERROR') {
      return <div className="grid gap-3">
        <Alert heading="Session could not be verified" variant="warning" announcement="polite">
          Sign out and sign in again.
          <ApiErrorReference error={state.error} />
        </Alert>
        <SignOutButton />
      </div>
    }
    return <ApiErrorState heading="Account identity unavailable" error={state.error} onRetry={retry} retryLabel="Retry verification" />
  }
  const { uid, email, email_verified: verified } = state.data
  return <dl className="grid gap-4 text-sm">
    <div><dt className="text-muted">Email address</dt><dd className="mt-1 font-semibold wrap-anywhere">{email ?? 'Unavailable'}</dd></div>
    <div><dt className="text-muted">Email verification</dt><dd className="mt-1 font-semibold">{verified ? 'Verified' : 'Unverified'}</dd></div>
    <div><dt className="text-muted">Account ID</dt><dd className="mt-1 font-semibold wrap-anywhere">{uid}</dd></div>
  </dl>
}

export function AccountPage() {
  const auth = useAuth()
  return <Card surface="elevated" className="max-w-2xl">
    <h1 className="mb-4 text-3xl font-bold">Account</h1>
    {auth.status === 'ready' && auth.user && <AccountIdentity user={auth.user} />}
    <nav aria-label="Private profiles" className="mt-5 flex flex-wrap gap-3 border-t border-line pt-4">
      <Link className="rounded-control py-2 text-sm font-semibold text-action-ink underline" to={profilePath}>Farmer profile</Link>
      <Link className="rounded-control py-2 text-sm font-semibold text-action-ink underline" to={farmProfilePath}>Farm profile</Link>
    </nav>
  </Card>
}
