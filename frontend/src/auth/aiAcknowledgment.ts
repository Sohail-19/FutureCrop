import { useCallback, useSyncExternalStore } from 'react'

export const aiAcknowledgmentVersion = '2'
const listeners = new Set<() => void>()
const sessionAcknowledgments = new Set<string>()

export function aiAcknowledgmentKey(uid: string) {
  return 'futurecrop.ai-acknowledgment.' + uid
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function useAiAcknowledgment(uid: string) {
  const key = aiAcknowledgmentKey(uid)
  const acknowledged = useSyncExternalStore(subscribe, useCallback(() => {
    if (sessionAcknowledgments.has(key)) return true
    try {
      return window.localStorage.getItem(key) === aiAcknowledgmentVersion
    } catch {
      return false
    }
  }, [key]), () => false)

  function acknowledge() {
    try {
      window.localStorage.setItem(key, aiAcknowledgmentVersion)
    } catch {
      sessionAcknowledgments.add(key)
    }
    for (const listener of listeners) listener()
  }

  return { acknowledged, acknowledge }
}
