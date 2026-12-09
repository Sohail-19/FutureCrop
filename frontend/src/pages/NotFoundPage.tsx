import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { notFoundTitle } from '../navigation/modules'
import { BackToDashboard } from './BackToDashboard'

export function NotFoundPage() {
  return (
    <Card className="max-w-2xl" footer={<BackToDashboard />}>
      <PageHeader title={notFoundTitle} description="The page you requested does not exist. Return to the Dashboard to find the planned modules." />
    </Card>
  )
}
