import { navigationText } from '../../i18n/navigationText'
import { useLocale } from '../../i18n/useLocale'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { NavLink, useOutletContext } from 'react-router'
import type { ReadOptions } from '../../api/client'
import { ApiError, clientError } from '../../api/errors'
import { privateNavigation } from '../../auth/navigation'
import type { AuthUser } from '../../auth/useAuth'
import { ApiErrorReference, ApiErrorState } from '../../components/shared/ApiErrorState'
import { Icon } from '../../components/Icon'
import type { IconName } from '../../components/Icon'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/EmptyState'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import './profiles.css'

type Read<T> = (getIdToken: () => Promise<string>, options: ReadOptions) => Promise<T>
type Write<T, Draft> = (data: Draft, getIdToken: () => Promise<string>, options: ReadOptions) => Promise<T>
export type ProfileFormProps<T, Draft> = {
  existing: T | null
  pending: boolean
  onSave: (draft: Draft) => void
  onCancel: () => void
}

export function ProfileWorkspace<T, Draft>({ title, icon, load, save, remove, details, editor: Editor }: {
  title: string
  icon: IconName
  load: Read<T | null>
  save: Write<T, Draft>
  remove?: Read<void>
  details: (data: T) => ReactNode
  editor: ComponentType<ProfileFormProps<T, Draft>>
}) {
  const { t } = useLocale('common')
  const profileKind = remove ? 'farm' : 'farmer'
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
    <div className="profile-workspace grid max-w-6xl gap-4">
      <Card surface="glass" className="profile-intro">
        <div className="relative flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="domain-mark grid size-12 shrink-0 place-items-center rounded-control sm:size-14" data-domain="crop"><Icon name={icon} className="size-6" /></span>
          <div className="min-w-0">
            <h1 className="font-heading text-[clamp(1.75rem,3.8vw,2.6rem)] leading-tight font-bold tracking-tight wrap-anywhere">{title}</h1>
            <p className="mt-1 text-sm text-muted">{t('only_your_account_can_view_or_change_this')}</p>
          </div>
        </div>
      </Card>
      <nav aria-label={t('private_profiles')} className="flex min-w-0 flex-wrap gap-1.5 text-sm font-semibold">
          {privateNavigation.map(({ path, name }) => (
            <NavLink key={path} to={path} end
              className={({ isActive }) => 'inline-flex min-h-11 items-center rounded-control border px-3 py-2 motion-safe:transition-colors ' +
                (isActive ? 'border-control bg-nav-active text-nav-active-ink' : 'border-line bg-surface text-action-ink hover:bg-neutral-soft')}>
              {navigationText(path, name)}
            </NavLink>
          ))}
      </nav>
      {state.status === 'loading' && <Card><Spinner label={t('profile_loading_' + profileKind)} /></Card>}
      {state.status === 'error' && <Card><ApiErrorState heading={t('profile_unavailable_' + profileKind)} error={state.error} onRetry={retry} retryLabel={t('retry_profile')} /></Card>}
      {state.status === 'success' && <>
        {change && !editing && !confirming && <Alert variant="success" announcement="polite">{t(change.message)}</Alert>}
        {error && <Alert variant="error" announcement="assertive" heading={t('profile_change_could_not_be_confirmed')}>
          {error.status === 401 ? t('profile_reauth') : error.status === 422
            ? t('profile_review_fields') : t('profile_check_connection')}
          <ApiErrorReference error={error} />
        </Alert>}
        {editing ? <Editor existing={existing} pending={pending}
          onSave={(draft) => void commit((options) => save(draft, token, options), 'profile_saved_' + profileKind)}
          onCancel={() => { setError(undefined); setEditing(false) }} /> : existing ? (
          <>
            <div className="profile-sections">{details(existing)}</div>
            {confirming && remove ? (
              <Card className="border-warning-ink">
                <h2 ref={confirmation} tabIndex={-1} className="text-lg font-bold">{t('delete_farm_profile')}</h2>
                <p className="mt-1 text-sm text-muted">{t('this_removes_your_saved_farm_details_including_any')}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="danger" loading={pending} loadingText={t('deleting')} onClick={() => void commit(async (options) => {
                    await remove(token, options)
                    return null
                  }, 'farm_profile_deleted')}>{t('confirm_deletion')}</Button>
                  <Button variant="outline" disabled={pending} onClick={() => { setError(undefined); setConfirming(false) }}>{t('keep_farm_profile')}</Button>
                </div>
              </Card>
            ) : (
              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={edit}>{t('profile_edit_' + profileKind)}</Button>
                  {remove && <Button variant="outline" onClick={() => setConfirming(true)}>{t('delete_farm_profile_118')}</Button>}
                </div>
              </Card>
            )}
          </>
        ) : (
          <EmptyState heading={t('profile_empty_' + profileKind)} description={t('you_can_create_one_when_you_re_ready')}
            action={<Button onClick={edit}>{t('profile_create_' + profileKind)}</Button>} />
        )}
      </>}
    </div>
  )
}

export function ProfileSection({ title, icon, className = '', children }: {
  title: string; icon: IconName; className?: string; children: ReactNode
}) {
  const id = useId()
  return <section className={className} aria-labelledby={id}>
    <Card className="h-full" header={
      <h2 id={id} className="flex min-w-0 items-center gap-2.5 text-lg font-bold wrap-anywhere">
        <span className="domain-mark grid size-8 shrink-0 place-items-center rounded-control" data-domain="crop">
          <Icon name={icon} className="size-4.5" />
        </span>
        {title}
      </h2>
    }>{children}</Card>
  </section>
}

export function ProfileDetails({ fields }: { fields: readonly (readonly [string, string | number | null])[] }) {
  const { t, locale } = useLocale()
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {fields.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-sm font-semibold text-muted">{label}</dt>
          <dd className="mt-1 wrap-anywhere">{typeof value === 'number' ? new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value) : value ?? t('common_unavailable')}</dd>
        </div>
      ))}
    </dl>
  )
}

export function SaveActions({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
  const { t } = useLocale('common')
  return <Card surface="elevated">
    <div className="flex flex-wrap gap-2">
      <Button loading={pending} loadingText={t('saving')} type="submit"><Icon name="success" className="size-4" />{t('save_profile')}</Button>
      <Button variant="outline" onClick={onCancel} disabled={pending}>{t('cancel')}</Button>
    </div>
  </Card>
}
