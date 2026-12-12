import { createContext, useContext } from 'react'
import type { createAuthSession } from './firebase'

type Session = ReturnType<typeof createAuthSession>
export type AuthUser = { uid: string; getIdToken: () => Promise<string> }
export type AuthState = { status: 'loading' | 'unconfigured' | 'unavailable' }
  | { status: 'ready'; session: Session; user: AuthUser | null }

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth() {
  const auth = useContext(AuthContext)
  if (auth === null) throw new Error('useAuth requires AuthProvider.')
  return auth
}
