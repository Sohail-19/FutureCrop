import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { getReadiness } from '../api/system'
import { getApiSuccessVersion, subscribeApiSuccess } from '../api/client'
import type { ReadOptions } from '../api/client'
import { useApiRequest } from './useApiRequest'

/** Recheck a failed startup probe once when normal API traffic establishes connectivity. */
export function useBackendReadiness() {
  const probeVersion = useRef(0)
  const recovered = useRef(false)
  const request = useCallback((options: ReadOptions) => {
    probeVersion.current = getApiSuccessVersion()
    return getReadiness(options)
  }, [])
  const { state, retry } = useApiRequest(request)
  const successVersion = useSyncExternalStore(subscribeApiSuccess, getApiSuccessVersion)

  useEffect(() => {
    if (state.status === 'success') recovered.current = false
    if (state.status === 'error' && !recovered.current && successVersion > probeVersion.current) {
      recovered.current = true
      retry()
    }
  }, [state.status, successVersion, retry])

  const retryManually = useCallback(() => {
    recovered.current = false
    retry()
  }, [retry])
  return { state, retry: retryManually }
}
