import { useId } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/errors'
import { ApiErrorReference } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import { useLocale } from '../../i18n/useLocale'
import { SchemeStatus, SchemeVerification } from './SchemeEvidence'
import { savedUnavailable } from './useSavedSchemes'
import type { useSavedSchemes } from './useSavedSchemes'

export type SavedModel = ReturnType<typeof useSavedSchemes>

export function SaveSchemeButton({ saved, id, name }: { saved: SavedModel; id: string; name: string }) {
  const { t } = useLocale('schemes')
  const messageId = useId()
  const { view } = saved
  if (view.status === 'guest') {
    return <Link className="scheme-link inline-flex min-h-11 items-center px-2" to="/login" state={{ returnTo: '/schemes' }}>
      {t('save_sign_in')}
    </Link>
  }
  const action = saved.actionFor(id)
  if (!action) {
    const loading = view.status === 'loading'
    return <div className="grid min-w-0 gap-x-2 gap-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled loading={loading} loadingText={t('saved_loading')}
          aria-label={t('save_named', { name })} aria-describedby={loading ? undefined : messageId}>
          {t('save_scheme')}
        </Button>
        {view.status === 'error' && <Button size="sm" variant="ghost" onClick={saved.reload}>{t('saved_retry')}</Button>}
        {view.status === 'ready' && <Link className="scheme-link inline-flex min-h-11 items-center rounded-control" to={{ hash: '#saved-schemes' }}>
          {t('saved_title')}
        </Link>}
      </div>
      {!loading && <p id={messageId} className="text-xs text-muted">
        {t(view.status === 'error' ? 'saved_controls_unavailable' : 'saved_more_hint')}
      </p>}
    </div>
  }
  const removing = action.action === 'remove'
  const feedback = view.status === 'ready' ? view.feedback : undefined
  const failure = feedback?.status === 'error' && feedback.operation.action !== 'more' && feedback.operation.id === id
  return <div className="grid min-w-0 justify-items-start gap-1">
    <Button size="sm" variant="outline" onClick={action.perform} disabled={action.disabled}
      loading={action.pending} loadingText={removing ? t('removing_saved') : t('saving_scheme')}
      aria-label={t(removing ? 'remove_named' : 'save_named', { name })} aria-describedby={failure ? messageId : undefined}>
      {t(removing ? 'saved_remove_label' : 'save_scheme')}
    </Button>
    {failure && <p id={messageId} className="text-xs text-warning-ink">{t('saved_action_error')}</p>}
  </div>
}

export function SavedSchemes({ saved, onSelect }: { saved: SavedModel; onSelect: (id: string) => void }) {
  const { t, language } = useLocale('schemes')
  const { view } = saved
  if (view.status === 'guest') return <Card><div className="grid gap-2">
    <p className="text-sm text-muted">{t('saved_guest')}</p>
    <Link className="scheme-link inline-flex min-h-11 items-center justify-self-start" to="/login" state={{ returnTo: '/schemes' }}>{t('save_sign_in')}</Link>
  </div></Card>
  if (view.status === 'loading') return <Card><Spinner label={t('saved_loading')} /></Card>
  if (view.status === 'error') return <Card><div className="grid gap-2">
    <Alert announcement="polite" variant="warning">
      {t(savedUnavailable(view.error) ? 'saved_unavailable' : 'saved_load_error')}
      {view.error instanceof ApiError && <ApiErrorReference error={view.error} />}
    </Alert>
    <Button variant="outline" size="sm" className="justify-self-start" onClick={saved.reload}>{t('retry')}</Button>
  </div></Card>
  const { data, feedback, pending } = view
  return <Card>
    <div className="grid gap-3">
      {feedback?.status === 'success' && feedback.action !== 'more' &&
        <p className="text-sm font-semibold text-success-ink" role="status">{t(feedback.action === 'save' ? 'saved_success' : 'removed_success')}</p>}
      {feedback?.status === 'error' && <div className="grid gap-2">
        <Alert announcement="polite" variant="warning">
          {t(savedUnavailable(feedback.error) ? 'saved_unavailable' : 'saved_action_error')}
          {feedback.error instanceof ApiError && <ApiErrorReference error={feedback.error} />}
        </Alert>
        <Button size="sm" variant="outline" className="justify-self-start"
          onClick={() => { void saved.act(feedback.operation) }}>{t('retry')}</Button>
      </div>}
      {data.items.length === 0 ? <div className="grid gap-1">
        <p className="text-sm text-muted">{t('saved_empty')}</p>
        <Link className="scheme-link inline-flex min-h-11 w-fit items-center rounded-control text-sm" to={{ hash: '#scheme-directory' }}>
          {t('return_to_directory')}
        </Link>
      </div> : <ul className="grid gap-2">
        {data.items.map((item) => <li key={item.scheme_id} className="saved-scheme-row grid min-w-0 items-center gap-2 rounded-control border border-line p-3">
          <div className="min-w-0">
            <h3 className="font-semibold wrap-anywhere">{item.scheme?.name[language] ?? item.scheme_id}</h3>
            {item.scheme ? <SchemeVerification date={item.scheme.last_verified} freshness={item.scheme.freshness} />
              : <p className="text-sm text-muted">{t(item.catalog_state === 'removed' ? 'saved_removed_record' : 'saved_catalog_unavailable')}</p>}
          </div>
          {item.scheme && <SchemeStatus status={item.scheme.status} freshness={item.scheme.freshness} />}
          <div className="flex flex-wrap gap-1">
            {item.scheme && <Button size="sm" variant="outline" aria-label={t('view_details_for', { scheme: item.scheme.name[language] })}
              onClick={() => onSelect(item.scheme_id)}>{t('view_details')}</Button>}
            <SaveSchemeButton saved={saved} id={item.scheme_id} name={item.scheme?.name[language] ?? item.scheme_id} />
          </div>
        </li>)}
      </ul>}
      {data.next_after && <Button size="sm" variant="outline" className="justify-self-start" disabled={!!pending}
        loading={pending?.action === 'more'} loadingText={t('saved_loading')} onClick={() => { void saved.act({ action: 'more' }) }}>
        {t('saved_more')}
      </Button>}
    </div>
  </Card>
}
