import { readRequestId } from '../../api/errors'
import type { ApiError } from '../../api/errors'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'

function errorMessage(error: ApiError) {
  switch (error.code) {
    case 'NETWORK_ERROR': return 'The backend could not be reached. Check the connection and try again.'
    case 'TIMEOUT': return 'The backend took too long to respond. Try again.'
    case 'INVALID_RESPONSE': return 'The backend returned an unexpected response. Try again.'
    case 'VALIDATION_ERROR': return 'The backend rejected this request. Try again or share the reference if the problem continues.'
    case 'NOT_FOUND': return 'The requested information could not be found on the backend.'
    case 'RATE_LIMITED': return 'Too many requests. Try again later.'
    case 'INTERNAL_ERROR': return 'The backend could not load this information. Try again.'
    case 'BAD_GATEWAY': return 'The data provider could not supply usable information. Try again shortly.'
    case 'SERVICE_UNAVAILABLE': return 'The backend is temporarily unavailable. Try again shortly.'
    case 'GATEWAY_TIMEOUT': return 'The data provider took too long to respond. Try again.'
    default: return 'This information could not be loaded. Try again.'
  }
}

export function ApiErrorReference({ error }: { error: ApiError }) {
  const requestId = readRequestId(error.requestId)
  return requestId && <p className="mt-1 text-xs">Reference <code className="wrap-anywhere">{requestId}</code></p>
}

export function ApiErrorState({ heading, error, onRetry, retryLabel }: {
  heading: string
  error: ApiError
  onRetry: () => void
  retryLabel: string
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Alert heading={heading} variant="warning" announcement="polite" className="min-w-0 basis-full sm:flex-1">
        <p>{errorMessage(error)}</p>
        <ApiErrorReference error={error} />
      </Alert>
      <Button size="sm" variant="outline" onClick={onRetry}>{retryLabel}</Button>
    </div>
  )
}
