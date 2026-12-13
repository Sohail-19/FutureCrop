import type { ModuleMetadata } from '../api/types'
import { Badge } from '../components/ui/Badge'
import { useLocale } from '../i18n/useLocale'

const variants = { planned: 'neutral', partial: 'info', available: 'success' } as const

export function ModuleStatusBadge({ status, id }: { status: ModuleMetadata['status']; id?: string }) {
  const { t } = useLocale()
  return <Badge id={id} variant={variants[status]}>{t('module_status_' + status)}</Badge>
}
