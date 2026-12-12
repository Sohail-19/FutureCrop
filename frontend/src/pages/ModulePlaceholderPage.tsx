import { Card } from '../components/ui/Card'
import type { ModuleNavigationItem } from '../navigation/modules'
import { BackToDashboard } from './BackToDashboard'
import { ModulePageIntro } from './ModulePageIntro'

export function ModulePlaceholderPage({ module }: { module: ModuleNavigationItem }) {
  return (
    <div className="max-w-4xl">
      <BackToDashboard />
      <ModulePageIntro module={module} summary="This module is planned. Its agricultural tools are still in development." />
      <Card header={<h2 className="text-xl font-bold tracking-tight">Planned capabilities</h2>}>
        <ul className="grid gap-3 ps-5 text-base leading-relaxed text-muted list-disc marker:text-primary">
          {module.capabilities.map((capability) => <li key={capability}>{capability}</li>)}
        </ul>
      </Card>
    </div>
  )
}
