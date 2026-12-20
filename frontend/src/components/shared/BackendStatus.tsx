import { useRef } from 'react'
import { useRetryCooldown } from '../../hooks/useRetryCooldown'
import { useLocale } from '../../i18n/useLocale'
import type { useBackendReadiness } from '../../hooks/useBackendReadiness'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ApiErrorReference } from './ApiErrorState'

export function BackendStatus({ className, request }: {
  className?: string
  request: ReturnType<typeof useBackendReadiness>
}) {
  const { t, locale } = useLocale('common')
  const { state, retry } = request
  const statusRef = useRef<HTMLDivElement>(null)
  const retryAt = state.status === 'error' ? state.error.retryAt : undefined
  const waiting = useRetryCooldown(retryAt)
  const notReady = state.status === 'error' && state.error.status === 503 && state.error.hasErrorEnvelope
  const errorLabel = state.status === 'error' && (notReady ? 'backend_not_ready'
    : request.reachable ? 'backend_reachable_unverified'
      : state.error.kind === 'timeout' ? 'backend_check_timeout'
        : state.error.kind === 'network' ? 'backend_unreachable' : 'backend_check_unverified')

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 ${className ?? ''}`}>
      <div ref={statusRef} role="status" aria-atomic="true" tabIndex={-1} className="min-w-0 rounded-control text-muted">
        {state.status === 'loading' && <Badge variant="info">{t('checking_backend')}</Badge>}
        {state.status === 'success' && <Badge variant="success">{t('backend_foundation_ready')}</Badge>}
        {state.status === 'error' && (
          <>
            <Badge variant="warning">{errorLabel && t(errorLabel)}</Badge>
            {waiting && <p className="mt-1 text-xs">{t('api_retry_after', {
              time: new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(retryAt),
            })}</p>}
            <details className="mt-1 text-xs">
              <summary className="cursor-pointer rounded-control text-action-ink">{t('backend_diagnostics')}</summary>
              <p>{t('api_error_' + state.error.code.toLowerCase(), { defaultValue: t('api_error_default') })}</p>
              <ApiErrorReference error={state.error} />
            </details>
          </>
        )}
      </div>
      {state.status === 'error' && <Button size="sm" variant="ghost" className="min-h-11" disabled={waiting}
        onClick={() => { statusRef.current?.focus({ preventScroll: true }); retry() }}>{t('retry_connection')}</Button>}
    </div>
  )
}
