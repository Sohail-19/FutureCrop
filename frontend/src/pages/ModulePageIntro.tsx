import { navigationText } from '../i18n/navigationText'
import { useLocale } from '../i18n/useLocale'
import { useCallback } from 'react'
import type { ReadOptions } from '../api/client'
import { getModuleStatus } from '../api/modules'
import { Icon } from '../components/Icon'
import { ApiErrorState } from '../components/shared/ApiErrorState'
import { Card } from '../components/ui/Card'
import { Spinner } from '../components/ui/Spinner'
import { useApiRequest } from '../hooks/useApiRequest'
import type { ModuleNavigationItem } from '../navigation/modules'
import { ModuleStatusBadge } from './ModuleStatusBadge'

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
        {state.status !== 'error' && <div role="status" className="module-intro-status text-muted">
          {state.status === 'loading' && <span className="flex items-center gap-2 text-sm"><Spinner decorative /> {t('loading_module_status')}</span>}
          {state.status === 'success' && <>
            <ModuleStatusBadge status={state.data.status} />
            <p className="text-xs font-semibold">{t('approved_feature_count', { count: state.data.planned_features })}</p>
          </>}
        </div>}
      </header>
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
