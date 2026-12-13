import { useEffect } from 'react'
import { getFarmer } from '../api/profiles'
import { useAuth } from '../auth/useAuth'
import { applyProfileLanguage, hasExplicitLanguage } from './index'

export function AccountLanguage() {
  const auth = useAuth()
  const user = auth.status === 'ready' ? auth.user : null
  useEffect(() => {
    if (hasExplicitLanguage()) return
    applyProfileLanguage('en')
    if (!user) return
    const controller = new AbortController()
    void (async () => {
      try {
        await Promise.resolve()
        if (controller.signal.aborted || hasExplicitLanguage()) return
        const profile = await getFarmer(() => user.getIdToken(), { signal: controller.signal })
        if (profile && !controller.signal.aborted) applyProfileLanguage(profile.preferred_language)
      } catch {
        // Public views remain usable if the private preference cannot be read.
      }
    })()
    return () => controller.abort()
  }, [user])
  return null
}
