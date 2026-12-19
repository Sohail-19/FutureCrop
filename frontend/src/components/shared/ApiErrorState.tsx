import { useRetryCooldown } from '../../hooks/useRetryCooldown'
import { useLocale } from '../../i18n/useLocale'
import { readRequestId } from '../../api/errors'
import type { ApiError } from '../../api/errors'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'

export function ApiErrorReference({ error }: { error: ApiError }) {
  const { t } = useLocale('common')
  const requestId = readRequestId(error.requestId)
  return requestId && <p className="mt-1 text-xs">{t('reference')} <code className="wrap-anywhere">{requestId}</code></p>
}

export function ApiErrorState({ heading, error, onRetry, retryLabel }: {
  heading: string
  error: ApiError
  onRetry: () => void
  retryLabel: string
}) {
  const { t, locale } = useLocale()
  const retryAt = error.retryAt
  const waiting = useRetryCooldown(retryAt)
  const message = error.providerError ? t('api_provider_' + error.providerError.replaceAll('-', '_'))
    : t('api_error_' + error.code.toLowerCase(), { defaultValue: t('api_error_default') })
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Alert heading={heading} variant="warning" announcement="polite" className="min-w-0 basis-full sm:flex-1">
        <p>{message}</p>
        {waiting && <p className="mt-1 text-sm">{t('api_retry_after', {
          time: new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(retryAt),
        })}</p>}
        <ApiErrorReference error={error} />
      </Alert>
      <Button size="sm" variant="outline" disabled={waiting}
        onClick={() => { if (retryAt === undefined || Date.now() >= retryAt) onRetry() }}>{retryLabel}</Button>
    </div>
  )
}
