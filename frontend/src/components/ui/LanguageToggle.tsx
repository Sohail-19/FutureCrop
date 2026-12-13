import { selectLanguage } from '../../i18n'
import { useLocale } from '../../i18n/useLocale'

export function LanguageToggle() {
  const { t, language } = useLocale()
  return <div role="group" aria-label={t('language_switch', { defaultValue: 'Display language' })}
    className="inline-flex shrink-0 rounded-full border border-control bg-canvas p-0.5">
    <button type="button" lang="en" aria-label="English" aria-pressed={language === 'en'} onClick={() => selectLanguage('en')}
      className="min-h-11 min-w-11 rounded-full px-1.5 text-xs font-bold text-muted aria-pressed:bg-primary aria-pressed:text-on-primary">EN</button>
    <button type="button" lang="hi" aria-label="हिंदी" aria-pressed={language === 'hi'} onClick={() => selectLanguage('hi')}
      className="min-h-11 min-w-11 rounded-full px-1 text-sm font-bold text-muted aria-pressed:bg-primary aria-pressed:text-on-primary">हिंदी</button>
  </div>
}
