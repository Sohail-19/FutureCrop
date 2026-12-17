import { navigationText } from '../i18n/navigationText'
import { useLocale } from '../i18n/useLocale'
import { Link } from 'react-router'
import type { ReactNode } from 'react'
import type { ModuleMetadata } from '../api/types'
import { Icon } from '../components/Icon'
import { Card } from '../components/ui/Card'
import { Skeleton } from '../components/ui/Skeleton'
import type { ModuleNavigationItem } from '../navigation/modules'
import { ModuleStatusBadge } from './ModuleStatusBadge'

export function DashboardModuleCard({ module, metadata, loading, children }: {
  module: ModuleNavigationItem
  metadata?: ModuleMetadata
  loading: boolean
  children: ReactNode
}) {
  const { t } = useLocale('common')
  const { id, path, name, icon } = module
  const featured = id === 'weather'
  const summary = `${id}-count${metadata ? ` ${id}-status` : ''}`

  return (
    <li className={`min-w-0 ${featured ? 'md:col-span-2' : ''}`} data-domain={id}>
      <Card surface={featured ? 'elevated' : 'standard'} className="module-card relative overflow-hidden">
        <article aria-labelledby={`${id}-title`} className="relative grid min-w-0 content-start gap-3">
          <Link to={path} aria-labelledby={`${id}-title`} aria-describedby={summary}
            className="module-link group grid min-h-11 min-w-0 gap-2 rounded-control">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="module-mark domain-mark grid size-11 shrink-0 place-items-center rounded-control"><Icon name={icon} className="size-6" /></span>
                <h3 id={`${id}-title`} className="font-bold tracking-tight wrap-anywhere text-lg sm:text-xl">{navigationText(path, name)}</h3>
              </div>
              {metadata && <ModuleStatusBadge id={`${id}-status`} status={metadata.status} />}
              {loading && <Skeleton className="h-6 w-14 rounded-full" />}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div id={`${id}-count`} className="text-xs font-semibold text-muted">
                {metadata ? t('approved_feature_count', { count: metadata.planned_features }) : loading ? <Skeleton className="h-3 w-20" /> : t('module_details_unavailable')}
              </div>
              <span className="module-action inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold wrap-anywhere group-hover:underline">
                {t('view_module')} <Icon name="forward" className="size-4" />
              </span>
            </div>
          </Link>
          <div className="min-w-0 border-t border-line pt-3 text-sm">{children}</div>
        </article>
      </Card>
    </li>
  )
}
