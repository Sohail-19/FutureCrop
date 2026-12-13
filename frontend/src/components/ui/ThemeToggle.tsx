import { useLocale } from '../../i18n/useLocale'
import { useTheme } from '../../theme/useTheme'
import { Icon } from '../Icon'
import { Button } from './Button'

export function ThemeToggle() {
  const { t } = useLocale('common')
  const { resolved, selectTheme } = useTheme()
  const dark = resolved === 'dark'

  return (
    <button type="button" role="switch" aria-label={t('dark_mode')} aria-checked={dark}
      onClick={() => selectTheme(dark ? 'light' : 'dark')}
      className="theme-toggle group inline-grid h-11 w-21 shrink-0 cursor-pointer rounded-full border border-control bg-canvas p-0.75 text-muted hover:border-action-ink">
      <span aria-hidden="true" className="relative isolate grid grid-cols-2 items-center">
        <span className="theme-toggle-indicator absolute inset-s-0 inset-y-0 -z-10 w-1/2 rounded-full border border-primary bg-primary shadow-panel
          motion-safe:transition-transform motion-safe:duration-(--duration-drawer) motion-safe:ease-(--ease-control)
          group-aria-checked:translate-x-full rtl:group-aria-checked:-translate-x-full" />
        <Icon name="sun" className="mx-auto size-4.5 text-on-primary group-aria-checked:text-muted" />
        <Icon name="moon" className="mx-auto size-4.5 group-aria-checked:text-on-primary" />
      </span>
    </button>
  )
}

export function UseSystemAppearance() {
  const { t } = useLocale('common')
  const { preference, selectTheme } = useTheme()
  return <Button variant="outline" aria-pressed={preference === 'system'} onClick={() => selectTheme('system')}>
    {t('use_system_appearance')}
  </Button>
}
