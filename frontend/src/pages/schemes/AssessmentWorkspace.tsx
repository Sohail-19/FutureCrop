import { useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AuthUser } from '../../auth/useAuth'
import { getFarm, getFarmer } from '../../api/profiles'
import { assessEligibility, recommendSchemes } from '../../api/schemes'
import type { Assessment, Detail, Recommendations, RuleField } from '../../api/schemes'
import { ApiError } from '../../api/errors'
import { ApiErrorReference } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { AlternativeRoutes, ClaimList, ConditionEvidence, SchemeStatus, SchemeVerification, Sources } from './SchemeEvidence'
import { Disclosure } from './SchemeDisclosure'
import { mergeSavedAnswers, parseAnswers, savedAnswers } from './profileFacts'
import { EligibilityField } from './EligibilityField'
import type { Draft, DraftField, PlotReference } from './profileFacts'

type Mode = 'all' | 'one'
type Result =
  | { key: string; status: 'loading' }
  | { key: string; status: 'success'; data: Assessment | Recommendations }
  | { key: string; status: 'error'; error: unknown }
const profileFields: RuleField[] = ['residence_state', 'farm_state', 'crop', 'landholding_hectares']
const fieldGroups: { title: string; fields: RuleField[] }[] = [
  { title: 'assessment_location_group', fields: ['residence_state', 'farm_state', 'land_tenure', 'landholding_hectares'] },
  { title: 'assessment_applicant_group', fields: ['farmer_category', 'age_years', 'income_taxpayer'] },
  { title: 'assessment_activity_group', fields: ['crop', 'irrigation_available', 'scheme_participation'] },
]

function AssessmentAnswer({ answer, showExplanation }: { answer: Assessment; showExplanation: boolean }) {
  const { t, locale } = useLocale('schemes')
  const pending = answer.conditions.filter((condition) => condition.state === 'official_verification')
  const official = pending.filter((condition) => condition.role !== 'exclusion')
  const pendingExclusions = pending.filter((condition) => condition.role === 'exclusion')
  const required = answer.conditions.filter(({ role }) => role === 'required')
  const exclusions = answer.conditions.filter(({ role }) => role === 'exclusion')
  const counts = [
    ...(required.length ? [
      ['screen_required_met', required.filter(({ state }) => state === 'satisfied').length],
      ['screen_required_failed', required.filter(({ state }) => state === 'not_satisfied').length],
    ] as const : []),
    ...(exclusions.length ? [
      ['screen_exclusions_matched', exclusions.filter(({ state }) => state === 'satisfied').length],
      ['screen_exclusions_ruled_out', exclusions.filter(({ state }) => state === 'not_satisfied').length],
    ] as const : []),
    ['screen_count_missing', answer.missing_fields.length],
    ['screen_count_official_verification', pending.length],
  ] as const
  const count = new Intl.NumberFormat(locale)
  const intake = answer.freshness.application_status === 'closed' ? 'assessment_closed'
    : answer.freshness.application_status === 'no_direct_application' ? 'assessment_service'
    : answer.freshness.application_status !== 'open' ? 'assessment_intake' : undefined
  return <div className="grid gap-3">
    {showExplanation && <p>{t('result_explain_' + answer.state)}</p>}
    <SchemeStatus status={answer.scheme_status} freshness={answer.freshness} />
    <SchemeVerification date={answer.last_verified} freshness={answer.freshness} />
    {intake && <p className="text-sm text-muted">{t(intake)}</p>}
    <p className="text-sm font-semibold">{t('authority')}</p>
    {answer.conditions.length > 0 && <dl className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-4">
      {counts.map(([label, total]) => <div key={label} className="min-w-0 rounded-control border border-line bg-surface p-2 wrap-anywhere">
        <dt className="text-xs text-muted">{t(label)}</dt>
        <dd className="font-bold tabular-nums">{count.format(total)}</dd>
      </div>)}
    </dl>}
    <AlternativeRoutes conditions={answer.conditions} />
    {answer.missing_fields.length > 0 && <div>
      <p className="text-sm font-semibold">{t('missing_fields')}</p>
      <ul className="list-disc ps-5 text-sm text-muted">{answer.missing_fields.map((field) => <li key={field}>{t('field_' + field)}</li>)}</ul>
    </div>}
    {pending.length > 0 && <div className="grid gap-2 rounded-control border border-line bg-surface p-3 text-sm">
      {official[0] && <div>
        <p className="font-semibold">{t('pending_official')} · {t('official_rule_count', { count: official.length })}</p>
        <ClaimList rows={official} />
      </div>}
      {pendingExclusions[0] && <div>
        <p className="font-semibold">{t('pending_exclusions')} · {t('official_rule_count', { count: pendingExclusions.length })}</p>
        <ClaimList rows={pendingExclusions} />
      </div>}
    </div>}
    <ClaimList rows={answer.limitations} />
    <Disclosure title={t('view_evidence')}>
      <ConditionEvidence conditions={answer.conditions} sources={answer.sources} />
      <Disclosure title={t('sources')}><Sources sources={answer.sources} /></Disclosure>
    </Disclosure>
  </div>
}

function AssessmentResults({ data, onSelect }: { data: Assessment | Recommendations; onSelect: (id: string) => void }) {
  const { t, language } = useLocale('schemes')
  if ('scheme_id' in data) {
    return <div className="scheme-result grid gap-3 rounded-control border border-line p-3 sm:p-4" data-assessment-state={data.state}>
      <h3 className="text-lg font-bold">{t('result_' + data.state)}</h3>
      <span className="sr-only" role="status">{t('result_' + data.state)}</span>
      <AssessmentAnswer answer={data} showExplanation />
    </div>
  }
  const groups = data.groups.filter((group) => group.items.length > 0)
  return <section aria-label={t('recommendations')} className="grid gap-3" data-assessment-results>
    <h3 className="text-lg font-bold">{t('recommendations')}</h3>
    <span className="sr-only" role="status">{t('recommendations')}</span>
    {groups.map((group, index) => <details key={group.state} open={index === 0} className="scheme-disclosure rounded-control border border-line">
      <summary className="min-h-11 cursor-pointer rounded-control px-3 py-2.5 font-semibold wrap-anywhere">
        {t('result_' + group.state)} <span className="text-sm font-normal text-muted">· {t('group_summary', { count: group.items.length })}</span>
      </summary>
      <div className="grid gap-3 border-t border-line p-3">
        <p className="text-sm text-muted">{t('result_explain_' + group.state)}</p>
        {group.items.map((answer) => <div key={answer.scheme_id} className="grid gap-2 rounded-control border border-line p-3">
          <h4 className="font-semibold">{answer.name[language]}</h4>
          <AssessmentAnswer answer={answer} showExplanation={false} />
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => onSelect(answer.scheme_id)}>{t('view_details')}</Button>
        </div>)}
      </div>
    </details>)}
  </section>
}


type Props = { user: AuthUser | null; mode: Mode; selected: Detail | null; available: boolean;
  catalogFields: RuleField[]; onMode: (mode: Mode) => void; onSelect: (id: string) => void }

export function AssessmentWorkspace({ user, mode, selected, available, catalogFields, onMode, onSelect }: Props) {
  const { t, language, locale } = useLocale('schemes')
  const [draft, setDraft] = useState<Draft>({})
  const [plot, setPlot] = useState<PlotReference | null>(null)
  const [importStatus, setImportStatus] = useState<'loading' | 'done' | 'empty' | 'error'>()
  const [errors, setErrors] = useState<Partial<Record<RuleField, string>>>({})
  const [result, setResult] = useState<Result>()
  const [needsRecheck, setNeedsRecheck] = useState(false)
  const resultRegion = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  const profile = useRef<AbortController | null>(null)
  const key = mode === 'one' ? selected?.scheme.id ?? 'no-selection' : 'directory'
  const [context, setContext] = useState(key)
  if (context !== key) {
    setContext(key)
    setResult(undefined)
    setErrors({})
    setNeedsRecheck(false)
    setImportStatus(undefined)
  }
  const fields = mode === 'one' ? selected?.assessment_fields ?? [] : catalogFields
  const currentResult = result?.key === key ? result : undefined
  const canImport = fields.some((field) => profileFields.includes(field))

  useLayoutEffect(() => () => {
    profile.current?.abort()
    request.current?.abort()
  }, [key])
  useLayoutEffect(() => {
    if (currentResult?.status === 'success' || currentResult?.status === 'error') {
      resultRegion.current?.focus({ preventScroll: true })
      resultRegion.current?.scrollIntoView?.({ block: 'start' })
    }
  }, [currentResult])

  function invalidate() {
    request.current?.abort()
    if (currentResult) setNeedsRecheck(true)
    setResult(undefined)
    setErrors({})
  }

  function edit(field: DraftField, value: string) {
    invalidate()
    setDraft((current) => ({ ...current, [field]: { value, origin: 'manual' } }))
  }

  async function importProfile() {
    if (!user || !canImport) return
    profile.current?.abort()
    const controller = new AbortController()
    profile.current = controller
    setImportStatus('loading')
    const options = { signal: controller.signal }
    const token = () => user.getIdToken()
    try {
      const [farmer, farm] = await Promise.all([
        fields.includes('residence_state') ? getFarmer(token, options) : Promise.resolve(null),
        fields.some((field) => field !== 'residence_state' && profileFields.includes(field))
          ? getFarm(token, options) : Promise.resolve(null),
      ])
      if (controller.signal.aborted) return
      const { answers, plot: area } = savedAnswers(farmer, farm, fields)
      const hasAnswers = Object.keys(answers).length > 0
      if (hasAnswers) invalidate()
      setDraft((current) => mergeSavedAnswers(current, answers))
      if (area) setPlot(area)
      setImportStatus(hasAnswers || area ? 'done' : 'empty')
    } catch {
      if (!controller.signal.aborted) {
        setImportStatus('error')
        controller.abort()
      }
    }
  }

  function confirmPlot() {
    if (!plot || draft.landholding_hectares) return
    invalidate()
    setDraft((current) => current.landholding_hectares ? current : {
      ...current, landholding_hectares: { value: String(plot.area), origin: 'profile' },
      area_unit: { value: plot.area_unit, origin: 'profile' },
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!available || (mode === 'one' && !selected)) return
    const parsed = parseAnswers(draft, fields)
    setNeedsRecheck(false)
    setErrors(parsed.errors)
    if (Object.keys(parsed.errors).length > 0) {
      setResult(undefined)
      return
    }
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setResult({ key, status: 'loading' })
    try {
      const options = { signal: controller.signal }
      const data = mode === 'one' && selected
        ? await assessEligibility(selected.scheme.id, parsed.facts, options) : await recommendSchemes(parsed.facts, options)
      if (!controller.signal.aborted) setResult({ key, status: 'success', data })
    } catch (error) {
      if (!controller.signal.aborted) setResult({ key, status: 'error', error })
    }
  }

  function reset() {
    invalidate()
    profile.current?.abort()
    setDraft({})
    setPlot(null)
    setImportStatus(undefined)
    setNeedsRecheck(false)
  }
  return <Card className="scheme-workspace">
    <form aria-label={t('workspace')} className="grid gap-4" onSubmit={submit} autoComplete="off">
      <p className="text-sm text-muted">{t('screen_intro')}</p>
      <Select label={t('mode')} value={mode} options={[
        { value: 'all', label: t('mode_all') }, { value: 'one', label: t('mode_one'), disabled: !selected },
      ]} onChange={(event) => {
        if (event.target.value === 'all' || event.target.value === 'one') {
          invalidate()
          onMode(event.target.value)
        }
      }} />
      {mode === 'one' && selected && <p className="font-semibold">{t('selected', { scheme: selected.scheme.name[language] })}</p>}
      {mode === 'one' && !selected && <p className="text-sm text-muted">{t('check_choose')}</p>}
      {available && mode === 'one' && selected && !fields.length && <p className="text-sm text-muted">{t('no_fields')}</p>}
      <div className="grid gap-3 rounded-control border border-line bg-elevated p-3">
        <p className="text-sm text-muted">{t('private_answers')}</p>
        {user ? <>
          {canImport && <div className="grid gap-2">
            <Button size="sm" variant="outline" className="justify-self-start" loading={importStatus === 'loading'} loadingText={t('importing')}
              onClick={() => { void importProfile() }}>{t('import')}</Button>
            <p className="text-sm text-muted">{t('profile_hint')}</p>
          </div>}
          {importStatus && importStatus !== 'loading' && <p className="text-sm" role="status">{t('import_' + (importStatus === 'error' ? 'failed' : importStatus))}</p>}
        </> : <p className="text-sm text-muted">{t('guest')}</p>}
        {plot && fields.includes('landholding_hectares') && !draft.landholding_hectares && <div className="grid gap-2">
          <p className="text-sm">{t('saved_plot', { area: new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(plot.area_hectares) })}</p>
          <p className="text-sm text-muted">{t('plot_hint')}</p>
          <Button size="sm" variant="outline" className="justify-self-start" onClick={confirmPlot}>{t('confirm_plot')}</Button>
        </div>}
      </div>
      {Object.keys(errors).length > 0 && <Alert variant="warning" announcement="polite">{t('invalid_answers')}</Alert>}
      {fields.length > 0 && <p className="text-sm text-muted">{t('assessment_optional_answers')}</p>}
      {fieldGroups.map((group) => {
        const visible = group.fields.filter((field) => fields.includes(field))
        return visible.length > 0 && <fieldset key={group.title} className="min-w-0 rounded-control border border-line px-3 pb-3">
          <legend className="px-1 text-sm font-semibold wrap-anywhere">{t(group.title)}</legend>
          <div className="scheme-fields mt-1 grid items-start gap-3 sm:grid-cols-2">
            {visible.map((field) => <EligibilityField key={field} field={field} draft={draft} errorKey={errors[field]} onEdit={edit} />)}
          </div>
        </fieldset>
      })}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!available || (mode === 'one' && !selected)}
          loading={currentResult?.status === 'loading'} loadingText={t('checking')}>
          {t(mode === 'one' ? 'run_check' : 'run_recommend')}
        </Button>
        <Button variant="ghost" onClick={reset}>{t('reset')}</Button>
      </div>
      {needsRecheck && <p className="text-sm text-muted" role="status">{t('assessment_inputs_changed')}</p>}
      {currentResult && currentResult.status !== 'loading' && <div ref={resultRegion} tabIndex={-1}
        aria-label={t('result')} role="region" className="min-w-0 rounded-control">
        {currentResult.status === 'error' ? <Alert variant="warning" announcement="polite">
          {t('assessment_failed')}{currentResult.error instanceof ApiError && <ApiErrorReference error={currentResult.error} />}
        </Alert> : <AssessmentResults data={currentResult.data} onSelect={onSelect} />}
      </div>}
    </form>
  </Card>
}
