import { i18n } from './index'
import advisoryEn from './locales/advisory.en.json'
import advisoryHi from './locales/advisory.hi.json'
import { localizedText } from './localizedText'
import type { Translated } from './localizedText'

export type { Translated } from './localizedText'

i18n.addResourceBundle('en', 'advisory', advisoryEn)
i18n.addResourceBundle('hi', 'advisory', advisoryHi)

export function translated(item: Translated, field: string, english: string): string {
  return localizedText('advisory', item, field, english)
}
