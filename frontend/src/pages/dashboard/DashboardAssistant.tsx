import { useId } from 'react'
import { Link } from 'react-router'
import { Icon } from '../../components/Icon'
import { useLocale } from '../../i18n/useLocale'
import { dashboardStarters } from '../assistant/assistantStarters'

export function DashboardAssistant({ signedIn }: { signedIn: boolean }) {
  const { t } = useLocale()
  const heading = useId()
  return <div className="grid gap-2.5">
    <p className="text-muted">{t(signedIn ? 'dashboard_assistant_ready' : 'dashboard_assistant_guest')}</p>
    <section aria-labelledby={heading}>
      <h4 id={heading} className="font-semibold">{t('starter_title')}</h4>
      <ul className="mt-1.5 grid gap-1">
        {dashboardStarters.map((starter) => <li key={starter} className="min-w-0">
          <Link to="/assistant" state={{ assistantStarter: starter }}
            className="module-action flex min-h-11 items-center justify-between gap-2 rounded-control border border-line bg-surface px-2.5 py-1.5 font-medium hover:bg-[var(--domain-background)] hover:underline">
            <span className="min-w-0 wrap-anywhere">{t(starter)}</span>
            <Icon name="forward" className="size-4 shrink-0" />
          </Link>
        </li>)}
      </ul>
    </section>
  </div>
}
