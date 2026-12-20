import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getReadiness } from '../api/system'
import { getApiSuccessVersion, subscribeApiSuccess } from '../api/client'
import type { ReadOptions } from '../api/client'
import { useApiRequest } from './useApiRequest'

/** Recheck a failed startup probe once when normal API traffic establishes connectivity. */
export function useBackendReadiness() {
  const probeVersion = useRef(0)
  const [incidentVersion, setIncidentVersion] = useState(getApiSuccessVersion)
  const recovered = useRef(false)
  const request = useCallback((options: ReadOptions) => {
    probeVersion.current = getApiSuccessVersion()
    return getReadiness(options)
  }, [])
  const { state, retry } = useApiRequest(request)
  const successVersion = useSyncExternalStore(subscribeApiSuccess, getApiSuccessVersion)
  const retryAt = state.status === 'error' ? state.error.retryAt : undefined

  useEffect(() => {
    if (state.status === 'success') recovered.current = false
    if (state.status === 'error' && !recovered.current && successVersion > probeVersion.current
      && (retryAt === undefined || Date.now() >= retryAt)) {
      recovered.current = true
      retry()
    }
  }, [state.status, successVersion, retry, retryAt])

  const retryManually = useCallback(() => {
    recovered.current = false
    setIncidentVersion(getApiSuccessVersion())
    retry()
  }, [retry])
  return { state, retry: retryManually, reachable: successVersion > incidentVersion }
}
