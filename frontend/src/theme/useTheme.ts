import { createContext, useContext } from 'react'
import type { ResolvedTheme, ThemePreference } from './preference'

export const ThemeContext = createContext<{
  preference: ThemePreference
  resolved: ResolvedTheme
  selectTheme: (preference: ThemePreference) => void
} | null>(null)

export function useTheme() {
  const theme = useContext(ThemeContext)
  if (!theme) throw new Error('Theme controls require a ThemeProvider.')
  return theme
}
