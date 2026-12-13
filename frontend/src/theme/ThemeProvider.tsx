import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { darkScheme, initialThemePreference, themeKey } from './preference'
import type { ResolvedTheme, ThemePreference } from './preference'
import { ThemeContext } from './useTheme'

function subscribeToSystem(onChange: () => void) {
  const system = window.matchMedia?.(darkScheme)
  system?.addEventListener('change', onChange)
  return () => system?.removeEventListener('change', onChange)
}

function systemTheme(): ResolvedTheme {
  return window.matchMedia?.(darkScheme).matches ? 'dark' : 'light'
}

const skipSubscription = () => () => {}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(initialThemePreference)
  const system = useSyncExternalStore(preference === 'system' ? subscribeToSystem : skipSubscription, systemTheme)
  const resolved = preference === 'system' ? system : preference

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.themePreference = preference
    root.dataset.theme = resolved
  }, [preference, resolved])

  function selectTheme(next: ThemePreference) {
    setPreference(next)
    try {
      window.localStorage.setItem(themeKey, next)
    } catch {
      // Keep the chosen theme for the current page session.
    }
  }

  return <ThemeContext value={{ preference, resolved, selectTheme }}>{children}</ThemeContext>
}
