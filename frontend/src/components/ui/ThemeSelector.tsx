import { isThemePreference } from '../../theme/preference'
import { useTheme } from '../../theme/useTheme'
import { Icon } from '../Icon'

export function ThemeSelector() {
  const { preference, selectTheme } = useTheme()

  return (
    <div className="relative w-[6.5rem]">
      <select aria-label="Theme" className="field-control appearance-none pe-8 text-sm" value={preference}
        onChange={(event) => {
          const next = event.currentTarget.value
          if (isThemePreference(next)) selectTheme(next)
        }}>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="system">System</option>
      </select>
      <Icon name="chevronDown" className="pointer-events-none absolute end-2 top-1/2 size-4 -translate-y-1/2" />
    </div>
  )
}
