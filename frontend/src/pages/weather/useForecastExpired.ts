import { useEffect, useState } from 'react'

export function useForecastExpired(expiry: string | undefined) {
  const [expired, setExpired] = useState<string>()
  useEffect(() => {
    if (!expiry) return
    const timer = window.setTimeout(() => setExpired(expiry), Math.max(0, Date.parse(expiry) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [expiry])
  return expiry !== undefined && expired === expiry
}
