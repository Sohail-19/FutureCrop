import { useCallback, useEffect, useRef, useState } from 'react'
import { listConversations } from '../../api/assistant'
import type { ConversationSummary } from '../../api/assistant'
import { ApiError } from '../../api/errors'

type HistoryList = {
  items: ConversationSummary[]
  next: string | null
  loading: boolean
  error: boolean
  unavailable: boolean
}

const initial: HistoryList = { items: [], next: null, loading: true, error: false, unavailable: false }

export function useAssistantHistory(getIdToken: () => Promise<string>) {
  const [list, setList] = useState<HistoryList>(initial)
  const active = useRef<AbortController | null>(null)
  const load = useCallback(async (after?: string) => {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setList((state) => ({ ...state, loading: true, error: false }))
    try {
      const next = await listConversations({ getIdToken, signal }, after)
      if (!signal.aborted) setList((state) => ({
        items: after ? [...state.items, ...next.items.filter(({ id }) => !state.items.some((item) => item.id === id))] : next.items,
        next: next.next_after, loading: false, error: false, unavailable: false,
      }))
    } catch (error) {
      if (!signal.aborted) setList((state) => ({
        ...state, loading: false, error: true,
        unavailable: error instanceof ApiError && error.status === 503,
      }))
    }
  }, [getIdToken])

  useEffect(() => {
    let ready = true
    void Promise.resolve().then(() => { if (ready) void load() })
    return () => { ready = false; active.current?.abort() }
  }, [load])

  const upsert = (item: ConversationSummary) => setList((state) => ({
    ...state, items: [item, ...state.items.filter(({ id }) => id !== item.id)],
  }))
  const remove = (id: string) => setList((state) => ({ ...state, items: state.items.filter((item) => item.id !== id) }))

  return { list, load, upsert, remove }
}
