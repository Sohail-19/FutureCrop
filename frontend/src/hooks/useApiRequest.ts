import { useCallback, useEffect, useState } from 'react'
import type { ReadOptions } from '../api/client'
import { ApiError, clientError } from '../api/errors'

type ReadRequest<T> = (options: ReadOptions) => Promise<T>
type Result<T> = { status: 'success'; data: T } | { status: 'error'; error: ApiError }

export function useApiRequest<T>(request: ReadRequest<T>) {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<{
    request: ReadRequest<T>
    attempt: number
    result: Result<T>
  }>()
  const state = settled?.request === request && settled.attempt === attempt
    ? settled.result
    : { status: 'loading' } as const
  const status = state.status
  const retryAt = state.status === 'error' ? state.error.retryAt : undefined

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    async function load() {
      // Let StrictMode clean up its first effect before making a request.
      await Promise.resolve()
      if (signal.aborted) return

      try {
        const data = await request({ signal })
        if (!signal.aborted) setSettled({ request, attempt, result: { status: 'success', data } })
      } catch (reason) {
        const error = reason instanceof ApiError ? reason : clientError('client')
        if (!signal.aborted && error.kind !== 'cancelled') {
          setSettled({ request, attempt, result: { status: 'error', error } })
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [request, attempt])

  const retry = useCallback(() => {
    if (status === 'error' && (retryAt === undefined || Date.now() >= retryAt)) {
      setAttempt((current) => current === attempt ? current + 1 : current)
    }
  }, [attempt, status, retryAt])

  const refresh = useCallback(() => {
    if (retryAt === undefined || Date.now() >= retryAt) setAttempt((current) => current + 1)
  }, [retryAt])

  return { state, retry, refresh }
}
