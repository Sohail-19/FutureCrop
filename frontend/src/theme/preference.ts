export type ResolvedTheme = 'light' | 'dark'
export type ThemePreference = ResolvedTheme | 'system'

export const themeKey = 'futurecrop.theme'
export const darkScheme = '(prefers-color-scheme: dark)'

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function initialThemePreference(): ThemePreference {
  const bootstrapped = document.documentElement.dataset.themePreference
  if (isThemePreference(bootstrapped)) return bootstrapped
  try {
    const stored = window.localStorage.getItem(themeKey)
    if (isThemePreference(stored)) return stored
  } catch {
    // The in-memory preference still works without storage.
  }
  return 'system'
}
