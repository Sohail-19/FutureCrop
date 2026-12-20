import { navigationText } from '../i18n/navigationText'
import { useLocale } from '../i18n/useLocale'
import { useCallback } from 'react'
import type { ReadOptions } from '../api/client'
import { getModuleStatus } from '../api/modules'
import { Icon } from '../components/Icon'
import { ApiErrorState } from '../components/shared/ApiErrorState'
import { Card } from '../components/ui/Card'
import { useApiRequest } from '../hooks/useApiRequest'
import type { ModuleNavigationItem } from '../navigation/modules'

export function ModulePageIntro({ module, description, summary }: {
  module: ModuleNavigationItem
  description?: string
  summary?: string
}) {
  const { t } = useLocale('common')
  const { id } = module
  const loadStatus = useCallback((options: ReadOptions) => getModuleStatus(id, options), [id])
  const { state, retry } = useApiRequest(loadStatus)

  return (
    <Card surface="elevated" data-domain={id} className="module-intro shared-module-intro">
      <header className="module-intro-header">
        <span className="domain-mark module-intro-icon">
          <Icon name={module.icon} className="size-6" />
        </span>
        <div className="module-intro-copy">
          <h1 className="font-heading font-bold tracking-tight wrap-anywhere">{navigationText(module.path, module.name)}</h1>
          <p className="text-muted wrap-anywhere">{description ?? t('module_description_' + id, { defaultValue: module.description })}</p>
        </div>
      </header>
      {state.status !== 'error' && <p role="status" className={state.status === 'success' && state.data.status === 'planned'
        ? 'mt-2 text-sm font-semibold text-muted' : 'sr-only'}>
        {state.status === 'loading' ? t('loading_module_status') : state.data.status === 'planned'
          ? t('module_status_planned') : t('module_metadata_ready')}
      </p>}
      {summary && <p className="module-intro-summary border-t border-line text-muted">{summary}</p>}
      {state.status === 'error' && (
        <div className="mt-5">
          <ApiErrorState heading={t('module_status_unavailable')} error={state.error}
            onRetry={retry} retryLabel={t('retry_module_status')} />
        </div>
      )}
    </Card>
  )
}
