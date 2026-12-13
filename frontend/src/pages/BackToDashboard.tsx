import { useLocale } from '../i18n/useLocale'
import { Link } from 'react-router'
import { Icon } from '../components/Icon'
import { dashboard } from '../navigation/modules'

export function BackToDashboard() {
  const { t } = useLocale('common')
  return (
    <Link to={dashboard.path}
      className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-sm font-semibold text-action-ink hover:bg-neutral-soft hover:underline motion-safe:transition-colors">
      <Icon name="back" className="size-4" />
      {t('back_to_dashboard')}
    </Link>
  )
}
