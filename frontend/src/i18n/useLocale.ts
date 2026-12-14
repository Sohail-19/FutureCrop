import { useTranslation } from 'react-i18next'
import { i18n } from './index'

type Namespace = 'common' | 'weather' | 'advisory' | 'crop' | 'market'

export function useLocale(namespace: Namespace = 'common') {
  const { t } = useTranslation(namespace, { i18n })
  const language = i18n.resolvedLanguage === 'hi' ? 'hi' : 'en'
  return { t, language, locale: language === 'hi' ? 'hi-IN' : 'en-IN' }
}
