import { createInstance } from 'i18next'
import { initReactI18next } from 'react-i18next'
import commonEn from './locales/common.en.json'
import commonHi from './locales/common.hi.json'
import weatherEn from './locales/weather.en.json'
import weatherHi from './locales/weather.hi.json'

export type Language = 'en' | 'hi'
export const languageKey = 'futurecrop.language'
export const isLanguage = (value: unknown): value is Language => value === 'en' || value === 'hi'

function loadDevicePreference(): Language | null {
  try {
    const value = window.localStorage.getItem(languageKey)
    return isLanguage(value) ? value : null
  } catch {
    return null
  }
}

let explicit = loadDevicePreference()
export const i18n = createInstance()
void i18n.use(initReactI18next).init({
  resources: {
    en: { common: commonEn, weather: weatherEn },
    hi: { common: commonHi, weather: weatherHi },
  },
  lng: explicit ?? 'en',
  supportedLngs: ['en', 'hi'],
  fallbackLng: 'en',
  defaultNS: 'common',
  ns: ['common', 'weather'],
  initAsync: false,
  interpolation: { escapeValue: false },
})

function updateDocument(language: string) {
  if (typeof document !== 'undefined') document.documentElement.lang = language
}
i18n.on('languageChanged', updateDocument)
updateDocument(i18n.language)

export function selectLanguage(language: Language) {
  explicit = language
  try { window.localStorage.setItem(languageKey, language) } catch {
    // The language still applies when storage is unavailable.
  }
  void i18n.changeLanguage(language)
}

export function hasExplicitLanguage() {
  return explicit !== null
}

export function applyProfileLanguage(language: Language) {
  if (!hasExplicitLanguage()) void i18n.changeLanguage(language)
}
