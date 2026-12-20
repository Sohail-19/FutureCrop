import { navigationText } from '../i18n/navigationText'
import { useLocale } from '../i18n/useLocale'
import { Link } from 'react-router'
import type { ReactNode } from 'react'
import type { ModuleMetadata } from '../api/types'
import { Icon } from '../components/Icon'
import { Card } from '../components/ui/Card'
import type { ModuleNavigationItem } from '../navigation/modules'

export function DashboardModuleCard({ module, metadata, children }: {
  module: ModuleNavigationItem
  metadata?: ModuleMetadata
  children: ReactNode
}) {
  const { t } = useLocale('common')
  const { id, path, name, icon } = module
  const featured = id === 'weather'
  const unavailable = metadata?.status === 'planned'
  const summary = unavailable ? `${id}-status` : undefined

  return (
    <li className={`min-w-0 ${featured ? 'module-featured' : ''}`} data-domain={id}>
      <Card surface={featured ? 'elevated' : 'standard'} className="module-card relative overflow-hidden">
        <article aria-labelledby={`${id}-title`} className="relative grid min-w-0 content-start gap-2.5">
          <Link to={path} aria-labelledby={`${id}-title`} aria-describedby={summary}
            className="module-link group grid min-h-11 min-w-0 gap-2 rounded-control">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="module-mark domain-mark grid size-11 shrink-0 place-items-center rounded-control"><Icon name={icon} className="size-6" /></span>
              <h3 id={`${id}-title`} className="min-w-0 font-bold tracking-tight wrap-anywhere text-lg sm:text-xl">{navigationText(path, name)}</h3>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              {unavailable && <span id={summary} className="text-xs font-semibold text-muted">{t('module_status_planned')}</span>}
              <span className="module-action ms-auto inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold wrap-anywhere group-hover:underline">
                {t('view_module')} <Icon name="forward" className="size-4" />
              </span>
            </div>
          </Link>
          <div className="min-w-0 border-t border-line pt-2.5 text-sm">{children}</div>
        </article>
      </Card>
    </li>
  )
}
