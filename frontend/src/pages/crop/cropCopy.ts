import { i18n } from '../../i18n'
import { localizedText } from '../../i18n/localizedText'
import type { Translated } from '../../i18n/localizedText'
import english from '../../i18n/locales/crop.en.json'
import hindi from '../../i18n/locales/crop.hi.json'

i18n.addResourceBundle('en', 'crop', english)
i18n.addResourceBundle('hi', 'crop', hindi)

export function cropText(item: Translated, field: string, english: string) {
  return localizedText('crop', item, field, english)
}
