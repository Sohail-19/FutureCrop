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
import { BackToDashboard } from './BackToDashboard'

export function ModulePlaceholderPage({ module }: { module: ModuleNavigationItem }) {
  const { id } = module
  const loadStatus = useCallback((options: ReadOptions) => getModuleStatus(id, options), [id])
  const { state, retry } = useApiRequest(loadStatus)

  return (
    <div className="max-w-4xl">
      <BackToDashboard />
      <Card surface="elevated" data-domain={id} className="module-intro mt-3 mb-6">
        <span className="domain-mark mb-4 flex size-12 items-center justify-center rounded-control">
          <Icon name={module.icon} className="size-6" />
        </span>
        <PageHeader title={module.name} description={module.description}
          action={state.status !== 'error' && (
            <div role="status" className="grid justify-items-start gap-1 text-muted sm:justify-items-end">
              {state.status === 'loading' && <span className="flex items-center gap-2 text-sm"><Spinner decorative /> Loading module status…</span>}
              {state.status === 'success' && (
                <>
                  <Badge variant="warning" className="capitalize">{state.data.status}</Badge>
                  <p className="text-xs font-semibold">{state.data.planned_features} planned features</p>
                </>
              )}
            </div>
          )} />
        <p className="mt-4 border-t border-line pt-3 text-sm text-muted">This module is planned. Its agricultural tools are still in development.</p>
        {state.status === 'error' && (
          <div className="mt-5">
            <ApiErrorState heading="Module status unavailable" error={state.error}
              onRetry={retry} retryLabel="Retry module status" />
          </div>
        )}
      </Card>
      <Card header={<h2 className="text-xl font-bold tracking-tight">Planned capabilities</h2>}>
        <ul className="grid gap-3 ps-5 text-base leading-relaxed text-muted list-disc marker:text-primary">
          {module.capabilities.map((capability) => <li key={capability}>{capability}</li>)}
        </ul>
      </Card>
    </div>
  )
}
