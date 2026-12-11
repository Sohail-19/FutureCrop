import { useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { darkScheme, initialThemePreference, themeKey } from './preference'
import type { ResolvedTheme, ThemePreference } from './preference'
import { ThemeContext } from './useTheme'

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(initialThemePreference)

  useLayoutEffect(() => {
    const root = document.documentElement
    const system = preference === 'system' ? window.matchMedia?.(darkScheme) : undefined
    const applyTheme = () => {
      const resolved: ResolvedTheme = preference === 'system' ? (system?.matches ? 'dark' : 'light') : preference
      root.dataset.theme = resolved
    }

    root.dataset.themePreference = preference
    applyTheme()
    system?.addEventListener('change', applyTheme)
    return () => system?.removeEventListener('change', applyTheme)
  }, [preference])

  function selectTheme(next: ThemePreference) {
    setPreference(next)
    try {
      window.localStorage.setItem(themeKey, next)
    } catch {
      // Keep the chosen theme for the current page session.
    }
  }

  return <ThemeContext value={{ preference, selectTheme }}>{children}</ThemeContext>
}
