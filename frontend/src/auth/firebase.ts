import { initializeApp } from 'firebase/app'
import {
  browserLocalPersistence, createUserWithEmailAndPassword, indexedDBLocalPersistence,
  initializeAuth, inMemoryPersistence, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut,
} from 'firebase/auth'
import type { User } from 'firebase/auth'
import type { FirebaseWebConfig } from './config'

const appName = 'futurecrop'

export function createAuthSession(config: FirebaseWebConfig) {
  const { protocol, hostname } = window.location
  if (protocol !== 'https:' && (import.meta.env.PROD || !['localhost', '127.0.0.1', '[::1]'].includes(hostname))) {
    throw new Error('Authentication requires a secure origin.')
  }

  // Both initializers reuse matching instances, including after a provider remount.
  const auth = initializeAuth(initializeApp(config, appName), {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence],
  })

  return {
    observe: (onUser: (user: User | null) => void, onError: () => void) => onAuthStateChanged(auth, onUser, onError),
    register: async (email: string, password: string) => { await createUserWithEmailAndPassword(auth, email, password) },
    login: async (email: string, password: string) => { await signInWithEmailAndPassword(auth, email, password) },
    resetPassword: (email: string) => sendPasswordResetEmail(auth, email),
    logout: () => signOut(auth),
  }
}
