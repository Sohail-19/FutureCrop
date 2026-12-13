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
  const { t } = useLocale()
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Alert heading={heading} variant="warning" announcement="polite" className="min-w-0 basis-full sm:flex-1">
        <p>{t('api_error_' + error.code.toLowerCase(), { defaultValue: t('api_error_default') })}</p>
        <ApiErrorReference error={error} />
      </Alert>
      <Button size="sm" variant="outline" onClick={onRetry}>{retryLabel}</Button>
    </div>
  )
}
