import { useCallback, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../../auth/useAuth'
import { AssistantDraftContext } from './assistantDraft'
import type { AssistantDraft } from './assistantDraft'

export function AssistantDraftProvider({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const owner = auth.status === 'ready' ? auth.user?.uid : undefined
  const [snapshot, setSnapshot] = useState<{ owner?: string; draft?: AssistantDraft }>({ owner })
  if (snapshot.owner !== owner) setSnapshot({ owner })

  const remember = useCallback((draft?: AssistantDraft) => {
    if (owner) setSnapshot((current) => current.owner === owner && (current.draft || draft) ? { owner, draft } : current)
  }, [owner])

  return <AssistantDraftContext value={{ draft: snapshot.owner === owner ? snapshot.draft : undefined, remember }}>
    {children}
  </AssistantDraftContext>
}
