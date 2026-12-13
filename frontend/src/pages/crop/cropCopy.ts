import { i18n } from '../../i18n'
import { localizedText } from '../../i18n/localizedText'
import type { Translated } from '../../i18n/localizedText'
import english from '../../i18n/locales/crop.en.json'
import hindi from '../../i18n/locales/crop.hi.json'

i18n.addResourceBundle('en', 'crop', english)
i18n.addResourceBundle('hi', 'crop', hindi)

export function cropPlace(value: string) {
  const places = ['Punjab', 'Haryana', 'Tamil Nadu', 'Tamil Nadu plains']
  const normalized = value.trim().toLowerCase().replace(/\s+/g, ' ')
  const place = places.find((candidate) => candidate.toLowerCase() === normalized)
  if (place) return i18n.t('place_' + place, { ns: 'crop' })
  if (normalized === 'tamil nadu hills') return i18n.t('place_tamil_nadu_hills', { ns: 'crop' })
  return value
}

export function cropText(item: Translated, field: string, english: string) {
  const messages = item.translations?.[field]
  if (!messages?.some(({ params }) => typeof params.region === 'string')) return localizedText('crop', item, field, english)
  const localized = messages.map(({ key, params }) => ({
    key, params: typeof params.region === 'string' ? { ...params, region: cropPlace(params.region) } : params,
  }))
  return localizedText('crop', { translations: { [field]: localized } }, field, english)
}
