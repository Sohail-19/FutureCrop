import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { getFirebaseWebConfig } from './config'
import { AuthContext } from './useAuth'
import type { AuthState } from './useAuth'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [config] = useState(getFirebaseWebConfig)
  const [state, setState] = useState<AuthState>({ status: config ? 'loading' : 'unconfigured' })

  useEffect(() => {
    if (!config) return
    let active = true
    let unsubscribe: (() => void) | undefined
    const unavailable = () => { if (active) setState({ status: 'unavailable' }) }

    void import('./firebase').then(({ createAuthSession }) => {
      if (!active) return
      const session = createAuthSession(config)
      unsubscribe = session.observe((user) => {
        if (active) setState({ status: 'ready', session, user })
      }, unavailable)
    }).catch(unavailable)

    return () => {
      active = false
      unsubscribe?.()
    }
  }, [config])

  return <AuthContext value={state}>{children}</AuthContext>
}
