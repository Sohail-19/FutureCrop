import { useCallback } from 'react'
import { Link } from 'react-router'
import type { ReadOptions } from '../../api/client'
import { getSavedSchemes, listSchemes } from '../../api/schemes'
import type { Summary } from '../../api/schemes'
import type { AuthUser } from '../../auth/useAuth'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { SchemeStatus } from '../schemes/SchemeEvidence'
import { formatDay } from '../schemes/formatSchemeDate'
import '../schemes/schemesLocale'

function SavedPreview({ user }: { user: AuthUser }) {
  const { t: common } = useLocale()
  const { t, language } = useLocale('schemes')
  const request = useApiRequest(useCallback((options: ReadOptions) =>
    getSavedSchemes(() => user.getIdToken(), undefined, options), [user]))
  return <div className="grid gap-2 border-t border-line pt-2">
    <Link to="/schemes#saved-schemes" className="inline-flex min-h-11 w-fit items-center rounded-control font-semibold text-action-ink underline">
      {t('saved_title')}
    </Link>
    {request.state.status === 'loading' && <Spinner label={t('saved_loading')} />}
    {request.state.status === 'error' && <ApiErrorState heading={t('saved_unavailable')}
      error={request.state.error} onRetry={request.retry} retryLabel={common('dashboard_retry')} />}
    {request.state.status === 'success' && (request.state.data.items.length ? <ul className="space-y-1">
      {request.state.data.items.slice(0, 2).map((item) => <li key={item.scheme_id} className="wrap-anywhere">
        {item.scheme ? <><span>{item.scheme.name[language]}</span><SchemeStatus status={item.scheme.status} freshness={item.scheme.freshness} /></> :
          <span className="text-muted">{t(item.catalog_state === 'removed' ? 'saved_removed_record' : 'saved_catalog_unavailable')}</span>}
        {item.scheme?.freshness.information_review_required && <p className="text-xs text-warning-ink">{t('review_note')}</p>}
      </li>)}
    </ul> : <p className="text-muted">{t('saved_empty')}</p>)}
  </div>
}

function CatalogEntries({ items }: { items: Summary[] }) {
  const { t: common } = useLocale()
  const { t, language, locale } = useLocale('schemes')
  return <>
      <ul className="grid divide-y divide-line">
        {items.map((scheme) => <li className="grid min-w-0 gap-1 py-2 first:pt-0" key={scheme.id}>
          <a className="w-fit font-semibold text-action-ink underline wrap-anywhere" href={scheme.information_url}>{scheme.name[language]}</a>
          <p className="wrap-anywhere">{scheme.primary_benefit.text[language]}</p>
          <p className="text-xs text-muted">{scheme.department[language]} · {t('verified_on', { date: formatDay(scheme.last_verified, locale) })}</p>
          <SchemeStatus status={scheme.status} freshness={scheme.freshness} />
          {scheme.freshness.information_review_required && <p className="text-xs text-warning-ink">{t('review_note')}</p>}
        </li>)}
      </ul>
      <p className="text-xs text-muted">{common('dashboard_scheme_limit')}</p>
  </>
}

function CatalogPreview({ state, stateLabel, fallbackFor }: { state?: string; stateLabel?: string; fallbackFor?: string }) {
  const { t: common } = useLocale()
  const { t } = useLocale('schemes')
  const request = useApiRequest(useCallback((options: ReadOptions) =>
    listSchemes({ scope: state ? 'state' : 'central', state, limit: fallbackFor ? 10 : 2, offset: 0 }, options), [state, fallbackFor]))
  const rows = request.state.status === 'success' ? request.state.data.items : undefined
  const items = fallbackFor ? rows?.filter((scheme) => scheme.scope === 'central' && !scheme.freshness.information_review_required &&
    (scheme.coverage === 'national' || scheme.states.includes(fallbackFor))).slice(0, 2) : rows
  return <div className="grid gap-2">
    <h4 className="font-semibold">{stateLabel ? common('dashboard_schemes_in_state', { state: stateLabel }) : common('dashboard_central_schemes')}</h4>
    {request.state.status === 'loading' && <Spinner label={t('loading')} />}
    {request.state.status === 'error' && <ApiErrorState heading={t('load_error')}
      error={request.state.error} onRetry={request.retry} retryLabel={common('dashboard_retry')} />}
    {items && (items.length ? <CatalogEntries items={items} /> : state ? <>
      <p role="status" className="text-muted">{common('dashboard_no_state_schemes')}</p>
      <CatalogPreview fallbackFor={state} />
    </> : <p role="status" className="text-muted">{common('dashboard_no_central_schemes')}</p>)}
  </div>
}

export function DashboardSchemes({ user, waiting, state, stateLabel }: {
  user: AuthUser | null; waiting: boolean; state?: string; stateLabel?: string
}) {
  const { t } = useLocale()
  return <div className="grid gap-2">
    {waiting ? <p className="text-muted">{t('dashboard_loading_farm')}</p> : <CatalogPreview state={state} stateLabel={stateLabel} />}
    {user && <SavedPreview user={user} />}
  </div>
}
