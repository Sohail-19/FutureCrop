import { useCallback, useSyncExternalStore } from 'react'

/** The clock can invalidate a snapshot without starting another provider request. */
export function useForecastExpired(expiry: string | undefined) {
  const deadline = expiry === undefined ? undefined : Date.parse(expiry)
  const subscribe = useCallback((notify: () => void) => {
    if (deadline === undefined) return () => undefined
    const timer = window.setTimeout(notify, Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(timer)
  }, [deadline])
  const snapshot = useCallback(() => deadline !== undefined && deadline <= Date.now(), [deadline])
  return useSyncExternalStore(subscribe, snapshot, () => false)
}
