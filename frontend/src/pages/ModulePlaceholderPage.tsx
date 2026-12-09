import { Icon } from '../components/Icon'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import type { ModuleNavigationItem } from '../navigation/modules'
import { BackToDashboard } from './BackToDashboard'

export function ModulePlaceholderPage({ module }: { module: ModuleNavigationItem }) {
  return (
    <div className="max-w-4xl">
      <BackToDashboard />
      <div className="mt-3 mb-6 rounded-panel border border-line bg-surface p-5 shadow-panel sm:p-7">
        <span className="mb-4 flex size-12 items-center justify-center rounded-control bg-secondary-soft text-primary">
          <Icon name={module.icon} className="size-6" />
        </span>
        <PageHeader title={module.name} description={module.description}
          action={<Badge variant="warning">Planned module</Badge>} />
      </div>
      <Card header={<h2 className="text-xl font-bold tracking-tight">Planned capabilities</h2>}>
        <ul className="grid gap-3 ps-5 text-base leading-relaxed text-muted list-disc marker:text-primary">
          {module.capabilities.map((capability) => <li key={capability}>{capability}</li>)}
        </ul>
      </Card>
    </div>
  )
}
