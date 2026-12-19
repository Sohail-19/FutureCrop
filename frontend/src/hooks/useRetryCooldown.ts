import { useEffect, useState } from 'react'

/** The timer only updates the retry control. It never starts a request. */
export function useRetryCooldown(retryAt: number | undefined) {
  const [expiredAt, setExpiredAt] = useState<number>()
  useEffect(() => {
    if (retryAt === undefined) return
    const timer = window.setTimeout(() => setExpiredAt(retryAt), Math.max(0, retryAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [retryAt])
  return retryAt !== undefined && expiredAt !== retryAt
}
