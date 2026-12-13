import { useLocale } from '../i18n/useLocale'
import { Card } from '../components/ui/Card'
import { Icon } from '../components/Icon'
import { PageHeader } from '../components/ui/PageHeader'
import { notFoundTitle } from '../navigation/modules'
import { BackToDashboard } from './BackToDashboard'

export function NotFoundPage() {
  const { t } = useLocale('common')
  return (
    <Card surface="elevated" className="module-intro max-w-2xl" footer={<BackToDashboard />}>
      <span className="domain-mark mb-4 grid size-12 place-items-center rounded-control"><Icon name="info" className="size-6" /></span>
      <PageHeader title={t('page_not_found', { defaultValue: notFoundTitle })} description={t('the_page_you_requested_does_not_exist_return')} />
    </Card>
  )
}
