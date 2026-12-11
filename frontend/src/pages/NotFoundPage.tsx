import { Card } from '../components/ui/Card'
import { Icon } from '../components/Icon'
import { PageHeader } from '../components/ui/PageHeader'
import { notFoundTitle } from '../navigation/modules'
import { BackToDashboard } from './BackToDashboard'

export function NotFoundPage() {
  return (
    <Card surface="elevated" className="module-intro max-w-2xl" footer={<BackToDashboard />}>
      <span className="domain-mark mb-4 grid size-12 place-items-center rounded-control"><Icon name="info" className="size-6" /></span>
      <PageHeader title={notFoundTitle} description="The page you requested does not exist. Return to the Dashboard to find the planned modules." />
    </Card>
  )
}
