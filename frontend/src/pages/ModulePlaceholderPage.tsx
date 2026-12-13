import { useLocale } from '../i18n/useLocale'
import { Card } from '../components/ui/Card'
import type { ModuleNavigationItem } from '../navigation/modules'
import { BackToDashboard } from './BackToDashboard'
import { ModulePageIntro } from './ModulePageIntro'

export function ModulePlaceholderPage({ module }: { module: ModuleNavigationItem }) {
  const { t } = useLocale('common')
  return (
    <div className="max-w-4xl">
      <BackToDashboard />
      <ModulePageIntro module={module} summary={t('this_module_is_planned_its_agricultural_tools_are')} />
      <Card header={<h2 className="text-xl font-bold tracking-tight">{t('planned_capabilities')}</h2>}>
        <ul className="grid gap-3 ps-5 text-base leading-relaxed text-muted list-disc marker:text-primary">
          {module.capabilities.map((capability, index) => <li key={capability}>{t('capability_' + module.id + '_' + index, { defaultValue: capability })}</li>)}
        </ul>
      </Card>
    </div>
  )
}
