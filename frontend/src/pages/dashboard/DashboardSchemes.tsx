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
import { SchemeBenefit, SchemeStatus, SchemeVerification } from '../schemes/SchemeEvidence'
import { centralForState } from '../schemes/schemeCoverage'
import '../schemes/schemesLocale'

function SavedPreview({ user }: { user: AuthUser }) {
  const { t: common } = useLocale()
  const { t, language } = useLocale('schemes')
  const request = useApiRequest(useCallback((options: ReadOptions) =>
    getSavedSchemes(() => user.getIdToken(), undefined, options), [user]))
  return <div className="grid gap-2 border-t border-line pt-2">
    <h4><Link to="/schemes#saved-schemes" className="inline-flex min-h-11 w-fit items-center rounded-control font-semibold text-action-ink underline">
      {t('saved_title')}
    </Link></h4>
    {request.state.status === 'loading' && <Spinner label={t('saved_loading')} />}
    {request.state.status === 'error' && <ApiErrorState heading={t('saved_unavailable')}
      error={request.state.error} onRetry={request.retry} retryLabel={common('dashboard_retry')} />}
    {request.state.status === 'success' && (request.state.data.items.length ? <ul className="grid gap-2">
      {request.state.data.items.slice(0, 2).map((item) => <li key={item.scheme_id} className="grid gap-1.5 rounded-control border border-line bg-surface p-2.5 wrap-anywhere">
        {item.scheme ? <>
          <p className="font-semibold">{item.scheme.name[language]}</p>
          <SchemeStatus status={item.scheme.status} freshness={item.scheme.freshness} />
          <SchemeVerification date={item.scheme.last_verified} freshness={item.scheme.freshness} />
        </> :
          <span className="text-muted">{t(item.catalog_state === 'removed' ? 'saved_removed_record' : 'saved_catalog_unavailable')}</span>}
      </li>)}
    </ul> : <p className="text-muted">{t('saved_empty')}</p>)}
  </div>
}

function CatalogEntries({ items }: { items: Summary[] }) {
  const { t: common } = useLocale()
  const { t, language } = useLocale('schemes')
  return <>
      <ul className="grid gap-2">
        {items.map((scheme) => <li className="grid min-w-0 gap-1.5 rounded-control border border-line bg-surface p-2.5" key={scheme.id}>
          <p className="text-xs font-semibold text-action-ink wrap-anywhere">{t('scope_' + scheme.scope)} · {t('category_' + scheme.category)}</p>
          <a className="w-fit font-semibold text-action-ink underline wrap-anywhere" href={scheme.information_url}>{scheme.name[language]}</a>
          <p className="text-xs text-muted wrap-anywhere">{scheme.department[language]}</p>
          <SchemeBenefit benefit={scheme.primary_benefit} />
          <SchemeStatus status={scheme.status} freshness={scheme.freshness} />
          <SchemeVerification date={scheme.last_verified} freshness={scheme.freshness} />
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
  const items = fallbackFor ? rows?.filter((scheme) => centralForState(scheme, fallbackFor) &&
    !scheme.freshness.information_review_required).slice(0, 2) : rows
  return <div className="grid gap-2">
    <h4 className="font-semibold">{stateLabel ? common('dashboard_schemes_in_state', { state: stateLabel }) : common('dashboard_central_schemes')}</h4>
    {request.state.status === 'loading' && <Spinner label={t('loading')} />}
    {request.state.status === 'error' && <ApiErrorState heading={t('load_error')}
      error={request.state.error} onRetry={request.retry} retryLabel={common('dashboard_retry')} />}
    {items && (items.length ? <CatalogEntries items={items} /> : state ? <>
      <p role="status" className="text-muted">{common('dashboard_no_state_schemes')}</p>
      <CatalogPreview fallbackFor={state} />
    </> : <p role="status" className="text-muted">{common('dashboard_no_central_schemes')}</p>)}
    <Link to="/schemes#scheme-directory"
      state={state ? { schemesState: state } : { schemesScope: 'central' }}
      className="inline-flex min-h-11 w-fit items-center rounded-control font-semibold text-action-ink underline">
      {t(state ? 'browse_state' : 'browse_central')}
    </Link>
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
