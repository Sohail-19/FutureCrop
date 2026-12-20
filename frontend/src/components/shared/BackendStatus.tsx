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
    : request.reachable ? 'backend_check_unverified'
      : state.error.kind === 'timeout' ? 'backend_check_timeout'
        : state.error.kind === 'network' ? 'backend_unreachable' : 'backend_check_unverified')

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 lg:flex-nowrap ${className ?? ''}`}>
      <div className="min-w-0">
        <div ref={statusRef} role="status" aria-atomic="true" tabIndex={-1} className="rounded-control text-muted">
          {state.status === 'loading' && <Badge variant="info">{t('checking_backend')}</Badge>}
          {state.status === 'success' && <Badge variant="success">{t('backend_foundation_ready')}</Badge>}
          {state.status === 'error' && <Badge variant="warning">{errorLabel && t(errorLabel)}</Badge>}
        </div>
        {state.status === 'error' && <details className="group relative mt-1 text-xs">
          <summary className="min-h-11 cursor-pointer rounded-control py-2 text-action-ink lg:min-h-0 lg:py-0">{t('backend_diagnostics')}</summary>
          <div className="mt-2 hidden gap-1 wrap-anywhere text-muted group-open:grid lg:absolute lg:end-0 lg:top-full lg:z-30 lg:w-72 lg:rounded-control lg:border lg:border-line lg:bg-surface lg:p-3 lg:shadow-panel">
            {request.reachable && !notReady && <p>{t('backend_other_requests_succeeded')}</p>}
            <p>{state.error.kind === 'network' ? t('backend_network_detail')
              : t('api_error_' + state.error.code.toLowerCase(), { defaultValue: t('api_error_default') })}</p>
            {waiting && <p>{t('api_retry_after', {
              time: new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(retryAt),
            })}</p>}
            <ApiErrorReference error={state.error} />
          </div>
        </details>}
      </div>
      {state.status === 'error' && <Button size="sm" variant="ghost" className="min-h-11 shrink-0" disabled={waiting}
        onClick={() => { statusRef.current?.focus({ preventScroll: true }); retry() }}>{t('retry_connection')}</Button>}
    </div>
  )
}
