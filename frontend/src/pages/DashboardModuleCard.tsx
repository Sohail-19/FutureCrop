import { navigationText } from '../i18n/navigationText'
import { useLocale } from '../i18n/useLocale'
import { Link } from 'react-router'
import type { ModuleMetadata } from '../api/types'
import { Icon } from '../components/Icon'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { Skeleton } from '../components/ui/Skeleton'
import type { ModuleNavigationItem } from '../navigation/modules'

export function DashboardModuleCard({ module, metadata, loading }: {
  module: ModuleNavigationItem
  metadata?: ModuleMetadata
  loading: boolean
}) {
  const { t } = useLocale('common')
  const { id, path, name, description, icon } = module
  const featured = id === 'weather'
  const summary = `${id}-description ${id}-count${metadata ? ` ${id}-status` : ''}`

  return (
    <li className={`min-w-0 ${featured ? 'md:col-span-2' : ''}`}>
      <Link to={path} aria-labelledby={`${id}-title`} aria-describedby={summary}
        className="module-link group block h-full rounded-panel" data-domain={id}>
        <Card surface={featured ? 'elevated' : 'standard'} className="module-card relative h-full overflow-hidden">
          {featured && <div className="module-orbit" aria-hidden="true"><Icon name="weather" className="size-16" /></div>}
          <div className={`module-card-content relative grid h-full min-w-0 content-start gap-3 ${featured ? 'md:max-w-[68%]' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <span className="module-mark domain-mark grid size-11 shrink-0 place-items-center rounded-control"><Icon name={icon} className="size-6" /></span>
              {metadata && <Badge id={`${id}-status`} variant={metadata.status === 'available' ? 'success' : 'neutral'}>{t('module_status_' + metadata.status)}</Badge>}
              {loading && <Skeleton className="h-6 w-14 rounded-full" />}
            </div>
            <div>
              <h3 id={`${id}-title`} className={`font-bold tracking-tight wrap-anywhere ${featured ? 'text-xl sm:text-2xl' : 'text-lg'}`}>{navigationText(path, name)}</h3>
              <p id={`${id}-description`} className="mt-1 text-sm leading-relaxed text-muted">{t('module_description_' + id, { defaultValue: description })}</p>
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line pt-2.5">
              <div id={`${id}-count`} className="text-xs font-semibold text-muted">
                {metadata ? t('approved_feature_count', { count: metadata.planned_features }) : loading ? <Skeleton className="h-3 w-20" /> : t('module_details_unavailable')}
              </div>
              <span className="module-action inline-flex items-center gap-2 text-sm font-semibold group-hover:underline">
                {t('view_module')} <Icon name="forward" className="size-4" />
              </span>
            </div>
          </div>
        </Card>
      </Link>
    </li>
  )
}
