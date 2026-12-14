import { useEffect, useRef, useState } from 'react'
import type { AuthUser } from '../../auth/useAuth'
import { ApiError } from '../../api/errors'
import { getSavedSchemes, removeSavedScheme, saveScheme } from '../../api/schemes'
import type { SavedPage, SavedScheme } from '../../api/schemes'

type Mutation = { action: 'save' | 'remove'; id: string } | { action: 'more' }
type Feedback = { status: 'success'; action: Mutation['action'] } | { status: 'error'; error: unknown; operation: Mutation }
type Loaded = { status: 'ready'; data: SavedPage; pending?: Mutation; feedback?: Feedback } | { status: 'error'; error: unknown }
type View = Loaded | { status: 'loading' } | { status: 'guest' }
type Snapshot = { user: AuthUser; attempt: number; view: Loaded }
type Active = { user: AuthUser; attempt: number; controller: AbortController; pending: boolean }

function mergeRows(first: SavedScheme[], second: SavedScheme[]) {
  const byId = new Map([...first, ...second].map((row) => [row.scheme_id, row]))
  return [...byId.values()].sort((a, b) => a.scheme_id < b.scheme_id ? -1 : a.scheme_id > b.scheme_id ? 1 : 0)
}

export function useSavedSchemes(user: AuthUser | null, authLoading = false) {
  const [settled, setSettled] = useState<Snapshot>()
  const [attempt, setAttempt] = useState(0)
  const active = useRef<Active | null>(null)
  if (settled && settled.user !== user) setSettled(undefined)
  const view: View = settled && settled.user === user && settled.attempt === attempt
    ? settled.view : user || authLoading ? { status: 'loading' } : { status: 'guest' }

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    const current = { user, attempt, controller, pending: false }
    active.current = current
    void (async () => {
      try {
        // Defer until after the first StrictMode cleanup.
        await Promise.resolve()
        if (controller.signal.aborted) return
        // Firebase's token method reads session state from its user object.
        const data = await getSavedSchemes(() => user.getIdToken(), undefined, { signal: controller.signal })
        if (!controller.signal.aborted) setSettled({ user, attempt, view: { status: 'ready', data } })
      } catch (error) {
        if (!controller.signal.aborted) setSettled({ user, attempt, view: { status: 'error', error } })
      }
    })()
    return () => {
      controller.abort()
      if (active.current === current) active.current = null
    }
  }, [attempt, user])

  async function act(operation: Mutation) {
    const current = active.current
    if (!current || current.user !== user || current.attempt !== attempt || current.pending ||
      current.controller.signal.aborted || view.status !== 'ready') return
    const { data } = view
    if (operation.action === 'more' && !data.next_after) return
    current.pending = true
    setSettled({ user, attempt, view: { status: 'ready', data, pending: operation } })
    const options = { signal: current.controller.signal }
    const token = () => user.getIdToken()
    try {
      let result: SavedPage
      if (operation.action === 'more') {
        const next = await getSavedSchemes(token, data.next_after ?? undefined, options)
        result = { items: mergeRows(data.items, next.items), next_after: next.next_after }
      } else if (operation.action === 'save') {
        const item = await saveScheme(operation.id, token, options)
        result = { ...data, items: mergeRows(data.items, [item]) }
      } else {
        await removeSavedScheme(operation.id, token, options)
        result = { ...data, items: data.items.filter((item) => item.scheme_id !== operation.id) }
      }
      if (!options.signal.aborted) setSettled({
        user, attempt, view: { status: 'ready', data: result, feedback: { status: 'success', action: operation.action } },
      })
    } catch (error) {
      if (!options.signal.aborted) setSettled({
        user, attempt, view: { status: 'ready', data, feedback: { status: 'error', error, operation } },
      })
    } finally {
      current.pending = false
    }
  }

  function actionFor(id: string) {
    if (view.status !== 'ready') return undefined
    const saved = view.data.items.some((item) => item.scheme_id === id)
    if (!saved && view.data.next_after && id > view.data.next_after) return undefined
    const action = saved ? 'remove' : 'save'
    return {
      action,
      pending: view.pending?.action === action && view.pending.id === id,
      disabled: !!view.pending,
      perform: () => { void act({ action, id }) },
    } as const
  }

  return {
    view, actionFor, act, reload: () => setAttempt((item) => item + 1),
  }
}

export function savedUnavailable(error: unknown) {
  return error instanceof ApiError && error.status === 503
}
