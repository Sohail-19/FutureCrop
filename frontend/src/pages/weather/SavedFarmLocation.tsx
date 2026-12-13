import { useCallback, useId } from 'react'
import { Link } from 'react-router'
import type { ReadOptions } from '../../api/client'
import { getFarm } from '../../api/profiles'
import { farmProfilePath } from '../../auth/navigation'
import type { AuthUser } from '../../auth/useAuth'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import type { SelectedLocation } from './LocationSelector'

export function SavedFarmLocation({ user, onSelect }: { user: AuthUser; onSelect: (location: SelectedLocation) => void }) {
  const headingId = useId()
  const request = useCallback((options: ReadOptions) => getFarm(() => user.getIdToken(), options), [user])
  const { state, retry } = useApiRequest(request)
  const farm = state.status === 'success' ? state.data : null
  const location: SelectedLocation | null = farm?.coordinates ? {
    ...farm.coordinates,
    label: farm.locality ?? farm.farm_name,
    context: [...new Set([farm.district, farm.state].filter(Boolean))].join(', '),
  } : null

  return <section aria-labelledby={headingId}>
    <Card surface="glass">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="flex items-center gap-2 text-lg font-bold">
            <Icon name="pin" className="size-5 text-action-ink" />Saved farm location
          </h2>
          {location && <p className="mt-1 text-sm text-muted wrap-anywhere">{farm?.farm_name}{location.label !== farm?.farm_name && ' · ' + location.label}</p>}
        </div>
        {location && <Button size="sm" onClick={() => onSelect(location)}>Use saved farm location</Button>}
      </div>
      {location && <p className="mt-2 text-sm text-muted">Using this location sends its coordinates to the forecast provider.</p>}
      {state.status === 'loading' && <div className="mt-2"><Spinner label="Checking your farm profile…" /></div>}
      {state.status === 'error' && <div className="mt-3"><ApiErrorState heading="Saved farm location unavailable"
        error={state.error} onRetry={retry} retryLabel="Retry farm profile" /></div>}
      {state.status === 'success' && !location && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <p className="text-muted">{farm ? 'Your farm profile has no saved coordinates.' : 'You haven’t created a farm profile.'}</p>
          <Link className="inline-flex min-h-11 items-center rounded-control font-semibold text-action-ink underline" to={farmProfilePath}>Manage farm profile</Link>
        </div>
      )}
    </Card>
  </section>
}
