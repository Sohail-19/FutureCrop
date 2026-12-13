import { navigationText } from '../i18n/navigationText'
import { useLocale } from '../i18n/useLocale'
import { useCallback } from 'react'
import type { ReadOptions } from '../api/client'
import { getModuleStatus } from '../api/modules'
import { Icon } from '../components/Icon'
import { ApiErrorState } from '../components/shared/ApiErrorState'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { Spinner } from '../components/ui/Spinner'
import { useApiRequest } from '../hooks/useApiRequest'
import type { ModuleNavigationItem } from '../navigation/modules'

export function ModulePageIntro({ module, description, summary }: {
  module: ModuleNavigationItem
  description?: string
  summary: string
}) {
  const { t } = useLocale('common')
  const { id } = module
  const loadStatus = useCallback((options: ReadOptions) => getModuleStatus(id, options), [id])
  const { state, retry } = useApiRequest(loadStatus)

  return (
    <Card surface="elevated" data-domain={id} className="module-intro mt-3 mb-6">
      <span className="domain-mark mb-4 flex size-12 items-center justify-center rounded-control">
        <Icon name={module.icon} className="size-6" />
      </span>
      <PageHeader title={navigationText(module.path, module.name)} description={description ?? t('module_description_' + id, { defaultValue: module.description })}
        action={state.status !== 'error' && (
          <div role="status" className="grid justify-items-start gap-1 text-muted sm:justify-items-end">
            {state.status === 'loading' && <span className="flex items-center gap-2 text-sm"><Spinner decorative /> {t('loading_module_status')}</span>}
            {state.status === 'success' && (
              <>
                <Badge variant={state.data.status === 'available' ? 'success' : 'warning'}>{t('module_status_' + state.data.status)}</Badge>
                <p className="text-xs font-semibold">{t('approved_feature_count', { count: state.data.planned_features })}</p>
              </>
            )}
          </div>
        )} />
      <p className="mt-4 border-t border-line pt-3 text-sm text-muted">{summary}</p>
      {state.status === 'error' && (
        <div className="mt-5">
          <ApiErrorState heading={t('module_status_unavailable')} error={state.error}
            onRetry={retry} retryLabel={t('retry_module_status')} />
        </div>
      )}
    </Card>
  )
}
