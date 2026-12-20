import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import type { ReadOptions } from '../../api/client'
import { getScheme, getSchemeDataStatus, getSchemeFilters, listSchemes } from '../../api/schemes'
import type { Catalog, CatalogQuery, DataStatus, Detail, Filters, Summary } from '../../api/schemes'
import { useAuth } from '../../auth/useAuth'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { findIndianState, stateOptions } from '../../i18n/indianStates'
import { useLocale } from '../../i18n/useLocale'
import type { ModuleNavigationItem } from '../../navigation/modules'
import { BackToDashboard } from '../BackToDashboard'
import { ModulePageIntro } from '../ModulePageIntro'
import { AssessmentWorkspace } from './AssessmentWorkspace'
import { SchemeBenefit, SchemeDetailCard, SchemeStatus, SchemeVerification } from './SchemeEvidence'
import { Disclosure } from './SchemeDisclosure'
import { formatDay } from './formatSchemeDate'
import { SavedSchemes, SaveSchemeButton } from './SavedSchemes'
import type { SavedModel } from './SavedSchemes'
import type { Checklist } from './SchemeGuidance'
import { useSavedSchemes } from './useSavedSchemes'
import { centralForState } from './schemeCoverage'
import './schemesLocale'
import './schemes.css'

const initial = { q: '', scope: '', state: '', category: '', status: '', application_status: '' }
type DirectoryFilters = typeof initial
const pageSize = 4
const filterKeys = ['q', 'scope', 'state', 'category', 'status', 'application_status'] as const

function initialFilters(state: unknown): DirectoryFilters {
  if (state && typeof state === 'object') {
    if ('schemesState' in state && typeof state.schemesState === 'string') {
      const region = findIndianState(state.schemesState)
      if (region) return { ...initial, scope: 'state', state: region[0] }
    }
    if ('schemesScope' in state && state.schemesScope === 'central') return { ...initial, scope: 'central' }
  }
  return initial
}

function reveal(heading: HTMLElement | null) {
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView?.({ block: 'start' })
}

function Overview({ status }: { status: DataStatus }) {
  const { t, language, locale } = useLocale('schemes')
  if (status.status !== 'available') return <Alert announcement="polite" variant="warning">{t('not_loaded')}</Alert>
  const format = new Intl.NumberFormat(locale)
  return <div className="grid gap-4">
    <dl className="scheme-metrics grid gap-3 md:grid-cols-3">
      <div><dt>{t('verified_schemes')}</dt><dd>{format.format(status.scheme_count)}</dd></div>
      <div><dt>{t('state_coverage')}</dt><dd className="scheme-state-list">
        {status.states.length ? new Intl.ListFormat(locale).format(status.states.map(({ name }) => name[language])) : t('no_listed_states')}
      </dd></div>
      <div><dt>{t('sources')}</dt><dd className="scheme-state-list">
        {status.last_verified ? t('verified_on', { date: formatDay(status.last_verified, locale) }) : t('unknown')}
      </dd></div>
    </dl>
    <div className="grid gap-1 text-sm text-muted">
      {status.review_required_count > 0 && <p>{t('needs_review_count', { count: status.review_required_count })}</p>}
      <p>{status.coverage_note[language]}</p>
      <p>{status.authority_notice[language]}</p>
    </div>
  </div>
}

function DirectoryControls({ options, draft, applied, onChange, onApply, onClear }: {
  options?: Filters; draft: DirectoryFilters; applied: DirectoryFilters
  onChange: (value: DirectoryFilters) => void; onApply: (value: DirectoryFilters) => void; onClear: () => void
}) {
  const { t, language } = useLocale('schemes')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onApply(draft)
  }
  const choices = (values: readonly string[] = [], prefix: string, any: string, selected: string) => {
    const available = selected && !values.includes(selected) ? [selected, ...values] : values
    return [{ value: '', label: t(any) }, ...available.map((value) => ({ value, label: t(prefix + value) }))]
  }
  const changed = filterKeys.some((key) => (key === 'q' ? draft.q.trim() : draft[key]) !== applied[key])
  const active = filterKeys.filter((key) => !!applied[key])
  function filterLabel(key: keyof DirectoryFilters) {
    if (key === 'q') return applied.q
    if (key === 'state') return findIndianState(applied.state)?.[language === 'hi' ? 2 : 1] ?? applied.state
    return t((key === 'application_status' ? 'window' : key) + '_' + applied[key])
  }
  return <form aria-label={t('directory')} onSubmit={submit} className="grid gap-3">
    <Input type="search" label={t('search')} helperText={t('search_hint')} value={draft.q} maxLength={120}
      onChange={(event) => onChange({ ...draft, q: event.target.value })} />
    <div className="scheme-filter-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <Select label={t('filter_scope')} value={draft.scope} options={choices(options?.scopes, 'scope_', 'any_scope', draft.scope)}
        onChange={(event) => onChange({ ...draft, scope: event.target.value, state: '' })} />
      <Select label={t('filter_state')} value={draft.state} disabled={draft.scope === 'central'} helperText={t('filter_state_hint')}
        options={[{ value: '', label: t('any_state') }, ...stateOptions.map(([value, en, hi]) => ({ value, label: language === 'hi' ? hi : en }))]}
        onChange={(event) => onChange({ ...draft, state: event.target.value, scope: event.target.value ? 'state' : draft.scope })} />
      <Select label={t('filter_category')} value={draft.category} options={choices(options?.categories, 'category_', 'any_category', draft.category)}
        onChange={(event) => onChange({ ...draft, category: event.target.value })} />
      <Select label={t('filter_status')} value={draft.status} options={choices(options?.statuses, 'status_', 'any_status', draft.status)}
        onChange={(event) => onChange({ ...draft, status: event.target.value })} />
      <Select label={t('filter_window')} value={draft.application_status}
        options={choices(options?.application_statuses, 'window_', 'any_window', draft.application_status)}
        onChange={(event) => onChange({ ...draft, application_status: event.target.value })} />
    </div>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" type="submit" disabled={!changed}>{t('apply')}</Button>
      <Button size="sm" variant="ghost" disabled={!changed && !active.length} onClick={onClear}>{t('clear')}</Button>
    </div>
    <div className="grid gap-2 border-t border-line pt-2 text-sm" role="status">
      <p className="font-semibold">{t('applied_filters')}</p>
      {active.length ? <ul className="flex flex-wrap gap-1.5">
        {active.map((key) => <li key={key} className="min-w-0 rounded-control bg-elevated px-2 py-1 text-xs wrap-anywhere">{filterLabel(key)}</li>)}
      </ul> : <p className="text-muted">{t('no_filters')}</p>}
      {changed && <p className="text-muted">{t('unapplied_filters')}</p>}
    </div>
  </form>
}

function ResultCard({ row, filters, selected, saved, onSelect }: {
  row: Summary; filters?: Filters; selected: boolean; saved: SavedModel; onSelect: () => void
}) {
  const { t, language, locale } = useLocale('schemes')
  const regions = filters?.states.filter((region) => row.states.includes(region.code))
  return <Card className="scheme-summary" data-selected={selected || undefined}>
    <div className="grid gap-2.5 wrap-anywhere">
      <div>
        <p className="text-xs font-semibold text-action-ink">{t('scope_' + row.scope)} · {t('category_' + row.category)}</p>
        <h3 className="mt-1 text-base font-bold leading-snug sm:text-lg">{row.name[language]}</h3>
        <p className="mt-1 text-sm text-muted">{row.department[language]} · {
          regions?.length ? new Intl.ListFormat(locale).format(regions.map((region) => region.name[language])) : t('coverage_' + row.coverage)}</p>
      </div>
      <div className="grid gap-1 rounded-control bg-elevated p-2.5 text-sm">
        <SchemeBenefit benefit={row.primary_benefit} />
        <p className="text-xs text-muted"><strong>{t('beneficiaries')}</strong> · {row.primary_beneficiary.text[language]}</p>
      </div>
      <SchemeStatus status={row.status} freshness={row.freshness} />
      <SchemeVerification date={row.last_verified} freshness={row.freshness} />
      <div className="flex flex-wrap gap-2">
        <Button variant={selected ? 'secondary' : 'outline'} size="sm"
          aria-controls="scheme-detail" aria-pressed={selected} aria-label={t('view_details_for', { scheme: row.name[language] })}
          onClick={onSelect}>{t(selected ? 'viewing_details' : 'view_details')}</Button>
        <SaveSchemeButton saved={saved} id={row.id} name={row.name[language]} />
      </div>
    </div>
  </Card>
}

function DirectoryResults({ data, filters, selectedId, saved, onSelect, onPage }: {
  data: Catalog; filters?: Filters; selectedId?: string; saved: SavedModel; onSelect: (id: string) => void; onPage: (offset: number) => void
}) {
  const { t, locale } = useLocale('schemes')
  const format = new Intl.NumberFormat(locale)
  const end = data.offset + data.items.length
  if (!data.items.length) return <Alert heading={t('empty')} announcement="polite">{t('empty_hint')}</Alert>
  return <>
    <p role="status" className="text-sm text-muted">{t('results', { start: format.format(data.offset + 1), end: format.format(end), count: format.format(data.total) })}</p>
    <ul className="scheme-results grid items-start gap-3 sm:grid-cols-2">
      {data.items.map((row) => <li className="min-w-0" key={row.id}>
        <ResultCard row={row} filters={filters} selected={selectedId === row.id} saved={saved} onSelect={() => onSelect(row.id)} />
      </li>)}
    </ul>
    {(data.offset > 0 || end < data.total) && <nav aria-label={t('result_pages')} className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" disabled={data.offset === 0} onClick={() => onPage(data.offset - data.limit)}>{t('previous')}</Button>
      <Button variant="outline" size="sm" disabled={end >= data.total} onClick={() => onPage(end)}>{t('next')}</Button>
    </nav>}
  </>
}

function toQuery(applied: DirectoryFilters, offset: number): CatalogQuery {
  const { q, scope, state, category, status, application_status } = applied
  return { q: q || undefined, scope: scope || undefined, state: state || undefined,
    category: category || undefined, status: status || undefined, application_status: application_status || undefined,
    offset, limit: pageSize }
}

function CentralFallback({ applied, selectedId, saved, onSelect, onBrowse }: {
  applied: DirectoryFilters; selectedId?: string; saved: SavedModel
  onSelect: (id: string) => void; onBrowse: () => void
}) {
  const { t, language } = useLocale('schemes')
  const state = findIndianState(applied.state)
  const request = useApiRequest(useCallback((options: ReadOptions) =>
    listSchemes({ ...toQuery(applied, 0), scope: 'central', state: undefined, limit: 12 }, options), [applied]))
  const items = request.state.status === 'success'
    ? request.state.data.items.filter((row) => centralForState(row, applied.state)).slice(0, pageSize) : undefined
  return <div className="grid gap-3">
    <Alert heading={t('no_dedicated_state', { state: state?.[language === 'hi' ? 2 : 1] ?? applied.state })} announcement="polite">
      {t('coverage_gap_help')}
    </Alert>
    <section aria-labelledby="scheme-central-fallback" className="grid gap-2">
      <h3 id="scheme-central-fallback" className="text-lg font-bold">{t('central_fallback')}</h3>
      <p className="text-sm text-muted">{t('central_fallback_help')}</p>
      {request.state.status === 'loading' && <Spinner label={t('loading')} />}
      {request.state.status === 'error' && <ApiErrorState heading={t('load_error')} error={request.state.error}
        onRetry={request.retry} retryLabel={t('retry')} />}
      {items && (items.length ? <ul className="scheme-results grid items-start gap-3 sm:grid-cols-2">
        {items.map((row) => <li key={row.id} className="min-w-0">
          <ResultCard row={row} selected={selectedId === row.id} saved={saved} onSelect={() => onSelect(row.id)} />
        </li>)}
      </ul> : <p role="status" className="text-sm text-muted">{t('empty_central_preview')}</p>)}
      <Button size="sm" variant="outline" className="justify-self-start" onClick={onBrowse}>{t('browse_all_central')}</Button>
    </section>
  </div>
}

export function SchemesPage({ module }: { module: ModuleNavigationItem }) {
  const { t, language } = useLocale('schemes')
  const auth = useAuth()
  const user = auth.status === 'ready' ? auth.user : null
  const location = useLocation()
  const [draft, setDraft] = useState(() => initialFilters(location.state))
  const [applied, setApplied] = useState(draft)
  const [offset, setOffset] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const [selected, setSelected] = useState<Detail | null>(null)
  const [mode, setMode] = useState<'all' | 'one'>('all')
  const [checklists, setChecklists] = useState<Record<string, Checklist>>({})
  const detailHeading = useRef<HTMLHeadingElement>(null)
  const directoryHeading = useRef<HTMLHeadingElement>(null)
  const checkerHeading = useRef<HTMLHeadingElement>(null)
  const savedHeading = useRef<HTMLHeadingElement>(null)
  const { hash } = location
  const metadata = useApiRequest(getSchemeDataStatus)
  const filters = useApiRequest(getSchemeFilters)
  const saved = useSavedSchemes(user, auth.status === 'loading')
  const options = filters.state.status === 'success' ? filters.state.data : undefined
  const availability = metadata.state.status === 'success' ? metadata.state.data : undefined
  const loadPage = useCallback((options: ReadOptions) => listSchemes(toQuery(applied, offset), options), [applied, offset])
  const catalog = useApiRequest(loadPage)
  const loadDetail = useCallback((options: ReadOptions) => selectedId ? getScheme(selectedId, options) : Promise.resolve(null), [selectedId])
  const detail = useApiRequest(loadDetail)
  const chosen = detail.state.status === 'success' ? detail.state.data : null
  const catalogRegions = options?.states ?? availability?.states
  const narrowedByOtherFilters = !!(applied.q || applied.category || applied.status || applied.application_status)
  const noDedicatedState = !!applied.state && catalog.state.status === 'success' && catalog.state.data.total === 0 &&
    (!narrowedByOtherFilters || !!catalogRegions && !catalogRegions.some(({ code }) => code === applied.state))

  useEffect(() => {
    if (hash === '#saved-schemes' && document.activeElement !== savedHeading.current) reveal(savedHeading.current)
  }, [hash])

  function apply(raw: DirectoryFilters) {
    const next = { ...raw, q: raw.q.trim() }
    setDraft(next)
    setApplied((current) => filterKeys.every((key) => next[key] === current[key]) ? current : next)
    setOffset(0)
  }

  function choose(id: string) {
    setSelectedId(id)
    reveal(detailHeading.current)
  }

  function browse(scope: 'central' | 'state') {
    apply({ ...initial, scope })
    reveal(directoryHeading.current)
  }

  function check(detail: Detail) {
    setSelected(detail)
    setMode('one')
    reveal(checkerHeading.current)
  }

  return <div data-domain="schemes" className="schemes-module min-w-0">
    <BackToDashboard />
    <ModulePageIntro module={module} description={t('intro')} summary={t('scope')} />
    <div className="schemes-workspace grid gap-5">
      <nav className="scheme-section-links flex flex-wrap gap-x-3 gap-y-1 border-y border-line" aria-label={t('section_nav')}>
        {([['scheme-directory', 'directory'], ['scheme-detail-heading', 'detail'], ['scheme-assessment', 'workspace'],
          ['saved-schemes', 'saved_title'], ['scheme-overview', 'overview']] as const).map(([id, label]) =>
          <Link key={id} className="scheme-link inline-flex min-h-11 items-center rounded-control px-1 text-sm" to={{ hash: '#' + id }}>
            {t(label)}
          </Link>)}
      </nav>
      <section className="grid gap-3" aria-labelledby="scheme-directory">
        <h2 className="text-xl font-bold" id="scheme-directory" ref={directoryHeading} tabIndex={-1}>{t('directory')}</h2>
        <Card>
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={applied.scope === 'central' ? 'secondary' : 'outline'}
                aria-pressed={applied.scope === 'central'} onClick={() => browse('central')}>{t('browse_central')}</Button>
              <Button size="sm" variant={applied.scope === 'state' ? 'secondary' : 'outline'}
                aria-pressed={applied.scope === 'state'} onClick={() => browse('state')}>{t('browse_state')}</Button>
            </div>
            {options && !options.application_statuses.includes('open') && <p className="text-sm text-muted">{t('no_open')}</p>}
            {filters.state.status === 'error' && <ApiErrorState heading={t('load_error')} error={filters.state.error} onRetry={filters.retry} retryLabel={t('retry')} />}
            <DirectoryControls options={options} draft={draft} applied={applied} onChange={setDraft} onApply={apply} onClear={() => apply(initial)} />
          </div>
        </Card>
        <div className="grid min-w-0 gap-4">
          <div className="grid min-w-0 content-start gap-3">
            {catalog.state.status === 'loading' && <Card><Spinner label={t('loading')} /></Card>}
            {noDedicatedState && <CentralFallback applied={applied} selectedId={selectedId} saved={saved} onSelect={choose}
              onBrowse={() => { apply({ ...applied, scope: 'central', state: '' }); reveal(directoryHeading.current) }} />}
            {catalog.state.status === 'success' && !noDedicatedState && <DirectoryResults data={catalog.state.data} filters={options}
              selectedId={selectedId} saved={saved} onSelect={choose} onPage={(page) => { setOffset(page); reveal(directoryHeading.current) }} />}
            {catalog.state.status === 'error' && <Card><ApiErrorState heading={t('load_error')} error={catalog.state.error} onRetry={catalog.retry} retryLabel={t('retry')} /></Card>}
          </div>
          <section id="scheme-detail" aria-labelledby="scheme-detail-heading" className="grid min-w-0 content-start gap-3">
            <h2 id="scheme-detail-heading" ref={detailHeading} tabIndex={-1} className="text-lg font-bold">{t('detail')}</h2>
            {!selectedId && <p className="text-sm text-muted">{t('select_detail')}</p>}
            {selectedId && detail.state.status === 'loading' && <Card><Spinner label={t('loading')} /></Card>}
            {selectedId && detail.state.status === 'error' &&
              <Card><ApiErrorState heading={t('load_error')} error={detail.state.error} onRetry={detail.retry} retryLabel={t('retry')} /></Card>}
            {chosen && <SchemeDetailCard key={chosen.scheme.id} detail={chosen} onCheck={() => check(chosen)}
              bookmark={<SaveSchemeButton saved={saved} id={chosen.scheme.id} name={chosen.scheme.name[language]} />}
              marks={checklists[chosen.scheme.id] ?? {}}
              onMark={(key, value) => setChecklists((current) => ({
                ...current, [chosen.scheme.id]: { ...current[chosen.scheme.id], [key]: value },
              }))}
              onClear={() => setChecklists((current) => ({ ...current, [chosen.scheme.id]: {} }))} />}
          </section>
        </div>
      </section>
      <section aria-labelledby="scheme-assessment" className="grid min-w-0 gap-3">
        <h2 className="text-xl font-bold" id="scheme-assessment" ref={checkerHeading} tabIndex={-1}>{t('workspace')}</h2>
        <AssessmentWorkspace key={user ? 'owner:' + user.uid : 'guest'} user={user} mode={mode} selected={selected}
          available={!!options && availability?.status === 'available'} catalogFields={options?.assessment_fields ?? []}
          onMode={setMode} onSelect={choose} />
      </section>
      <section className="grid min-w-0 gap-3" aria-labelledby="saved-schemes">
        <h2 className="text-xl font-bold" id="saved-schemes" ref={savedHeading} tabIndex={-1}>{t('saved_title')}</h2>
        <SavedSchemes saved={saved} onSelect={choose} />
      </section>
      <section aria-labelledby="scheme-overview">
        <Card header={<h2 id="scheme-overview" tabIndex={-1} className="font-bold">{t('overview')}</h2>}>
          {metadata.state.status === 'loading' && <Spinner label={t('loading')} />}
          {metadata.state.status === 'error' && <ApiErrorState heading={t('load_error')} error={metadata.state.error} onRetry={metadata.retry} retryLabel={t('retry')} />}
          {availability && <Disclosure title={t('catalog_coverage_details')}><Overview status={availability} /></Disclosure>}
        </Card>
      </section>
    </div>
  </div>
}
