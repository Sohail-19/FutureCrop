import { getReadiness } from '../../api/system'
import { useApiRequest } from '../../hooks/useApiRequest'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ApiErrorReference } from './ApiErrorState'

export function BackendStatus({ className }: { className: string }) {
  const { state, retry } = useApiRequest(getReadiness)
  const notReady = state.status === 'error' && state.error.status === 503 && state.error.hasErrorEnvelope

  return (
    <div className={`flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 ${className}`}>
      <div role="status" aria-atomic="true" className="min-w-0 text-muted">
        {state.status === 'loading' && <Badge variant="info">Checking backend…</Badge>}
        {state.status === 'success' && <Badge variant="success">Backend foundation ready</Badge>}
        {state.status === 'error' && (
          <>
            <Badge variant="warning">{notReady ? 'Backend not ready' : 'Unable to connect to backend'}</Badge>
            <ApiErrorReference error={state.error} />
          </>
        )}
      </div>
      {state.status === 'error' && <Button size="sm" variant="ghost" onClick={retry}>Retry connection</Button>}
    </div>
  )
}
