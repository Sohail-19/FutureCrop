import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../../auth/useAuth'
import { AssistantDraftContext } from './assistantDraft'
import type { AssistantDraft } from './assistantDraft'

export function AssistantDraftProvider({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const owner = auth.status === 'ready' ? auth.user?.uid : undefined
  const [snapshot, setSnapshot] = useState<{ owner?: string; draft?: AssistantDraft; retryAt?: number }>({ owner })
  if (snapshot.owner !== owner) setSnapshot({ owner })

  const remember = useCallback((draft?: AssistantDraft) => {
    if (owner) setSnapshot((current) => current.owner === owner && (current.draft || draft) ? { ...current, draft } : current)
  }, [owner])
  const retryAt = snapshot.owner === owner ? snapshot.retryAt : undefined
  const deferRetry = useCallback((until: number) => {
    if (owner) setSnapshot((current) => current.owner === owner && until > (current.retryAt ?? 0)
      ? { ...current, retryAt: until } : current)
  }, [owner])
  useEffect(() => {
    if (!retryAt) return
    const timer = window.setTimeout(() => {
      setSnapshot((current) => current.owner === owner && current.retryAt === retryAt
        ? { ...current, retryAt: undefined } : current)
    }, Math.max(0, retryAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [owner, retryAt])

  return <AssistantDraftContext value={{ draft: snapshot.owner === owner ? snapshot.draft : undefined, remember, retryAt, deferRetry }}>
    {children}
  </AssistantDraftContext>
}
