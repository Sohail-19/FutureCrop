import { i18n } from './index'

type Message = { key: string; params: Record<string, string | number> }
export type Translated = { translations?: Record<string, Message[]> }

export function localizedText(namespace: string, item: Translated, field: string, english: string): string {
  if (i18n.resolvedLanguage !== 'hi') return english
  const messages = item.translations?.[field]
  if (!Array.isArray(messages) || !messages.length) return english
  const rendered: string[] = []
  for (const message of messages) {
    if (!message || typeof message.key !== 'string' || !/^[a-z][a-z0-9_]{0,100}$/.test(message.key) ||
      !i18n.exists(message.key, { ns: namespace, lng: 'hi', fallbackLng: false })) return english
    const params = Object.fromEntries(Object.entries(message.params ?? {}).map(([key, value]) => [
      key, typeof value === 'number' ? new Intl.NumberFormat('hi-IN').format(value) : value,
    ]))
    rendered.push(i18n.t(message.key, { ns: namespace, replace: params }))
  }
  return rendered.join(' ')
}
