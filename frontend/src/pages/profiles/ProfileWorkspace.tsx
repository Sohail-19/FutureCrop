import { useCallback, useEffect, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { Link, useOutletContext } from 'react-router'
import type { ReadOptions } from '../../api/client'
import { ApiError, clientError } from '../../api/errors'
import { privateNavigation } from '../../auth/navigation'
import type { AuthUser } from '../../auth/useAuth'
import { ApiErrorReference, ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/EmptyState'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'

type Read<T> = (getIdToken: () => Promise<string>, options: ReadOptions) => Promise<T>
type Write<T, Draft> = (data: Draft, getIdToken: () => Promise<string>, options: ReadOptions) => Promise<T>
export type ProfileFormProps<T, Draft> = {
  existing: T | null
  pending: boolean
  onSave: (draft: Draft) => void
  onCancel: () => void
}

export function ProfileWorkspace<T, Draft>({ title, load, save, remove, details, editor: Editor }: {
  title: string
  load: Read<T | null>
  save: Write<T, Draft>
  remove?: Read<void>
  details: (data: T) => ReactNode
  editor: ComponentType<ProfileFormProps<T, Draft>>
}) {
  const user = useOutletContext<AuthUser>()
  const token = useCallback(() => user.getIdToken(), [user])
  const request = useCallback((options: ReadOptions) => load(token, options), [load, token])
  const { state, retry } = useApiRequest(request)
  const [change, setChange] = useState<{ data: T | null; message: string }>()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ApiError>()
  const active = useRef<AbortController>(null)
  const confirmation = useRef<HTMLHeadingElement>(null)
  const existing = change ? change.data : state.status === 'success' ? state.data : null

  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => { if (confirming) confirmation.current?.focus() }, [confirming])

  async function commit(mutation: (options: ReadOptions) => Promise<T | null>, message: string) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setError(undefined)
    try {
      const data = await mutation({ signal: controller.signal })
      if (controller.signal.aborted) return
      setChange({ data, message })
      setEditing(false)
      setConfirming(false)
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof ApiError ? reason : clientError('client'))
    } finally {
      active.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  function edit() {
    setError(undefined)
    setEditing(true)
  }

  return (
    <div className="grid max-w-3xl gap-4">
      <Card surface="elevated">
        <nav aria-label="Private profiles" className="mb-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
          {privateNavigation.filter(({ name }) => name !== title).map(({ path, name }) => (
            <Link key={path} to={path} className="rounded-control text-action-ink underline">{name}</Link>
          ))}
        </nav>
        <h1 className="text-3xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-muted">Only your account can view or change this profile.</p>
      </Card>
      {state.status === 'loading' && <Card><Spinner label={'Loading ' + title.toLowerCase() + '…'} /></Card>}
      {state.status === 'error' && <Card><ApiErrorState heading={title + ' unavailable'} error={state.error} onRetry={retry} retryLabel="Retry profile" /></Card>}
      {state.status === 'success' && <>
        {change && !editing && !confirming && <Alert variant="success" announcement="polite">{change.message}</Alert>}
        {error && <Alert variant="error" announcement="assertive" heading="Profile change could not be confirmed">
          {error.status === 401 ? 'Sign in again to continue.' : error.status === 422
            ? 'Review the fields and try again.' : 'Check the connection and try again.'}
          <ApiErrorReference error={error} />
        </Alert>}
        {editing ? <Editor existing={existing} pending={pending}
          onSave={(draft) => void commit((options) => save(draft, token, options), title + ' saved.')}
          onCancel={() => { setError(undefined); setEditing(false) }} /> : existing ? (
          <Card>
            {details(existing)}
            {confirming && remove ? (
              <div className="mt-5 grid gap-2 border-t border-line pt-4">
                <h2 ref={confirmation} tabIndex={-1} className="text-lg font-bold">Delete farm profile?</h2>
                <p className="text-sm text-muted">This removes your saved farm details, including any coordinates and soil readings.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="danger" loading={pending} loadingText="Deleting…" onClick={() => void commit(async (options) => {
                    await remove(token, options)
                    return null
                  }, 'Farm profile deleted.')}>Confirm deletion</Button>
                  <Button variant="outline" disabled={pending} onClick={() => { setError(undefined); setConfirming(false) }}>Keep farm profile</Button>
                </div>
              </div>
            ) : (
              <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
                <Button onClick={edit}>Edit {title.toLowerCase()}</Button>
                {remove && <Button variant="outline" onClick={() => setConfirming(true)}>Delete farm profile</Button>}
              </div>
            )}
          </Card>
        ) : (
          <EmptyState heading={'No ' + title.toLowerCase() + ' saved'} description="You can create one when you’re ready."
            action={<Button onClick={edit}>Create {title.toLowerCase()}</Button>} />
        )}
      </>}
    </div>
  )
}

export function ProfileDetails({ fields }: { fields: readonly (readonly [string, string | number | null])[] }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {fields.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-sm font-semibold text-muted">{label}</dt>
          <dd className="mt-1 wrap-anywhere">{value ?? 'Unavailable'}</dd>
        </div>
      ))}
    </dl>
  )
}

export function SaveActions({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
  return <div className="flex flex-wrap gap-2">
    <Button loading={pending} loadingText="Saving…" type="submit">Save profile</Button>
    <Button variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button>
  </div>
}
