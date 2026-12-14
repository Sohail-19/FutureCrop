import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AuthUser } from '../../auth/useAuth'
import { getFarm, getFarmer } from '../../api/profiles'
import { assessEligibility, recommendSchemes } from '../../api/schemes'
import type { Assessment, Detail, Facts, Recommendations, RuleField } from '../../api/schemes'
import { ApiError } from '../../api/errors'
import { ApiErrorReference } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { ClaimList, ConditionEvidence, SchemeStatus, Sources } from './SchemeEvidence'
import { Disclosure } from './SchemeDisclosure'
import { formatDay } from './formatSchemeDate'
import { mergeSavedAnswers, savedAnswers, stateOptions } from './profileFacts'
import type { Draft, DraftField, PlotReference } from './profileFacts'

type Mode = 'all' | 'one'
type Result =
  | { key: string; status: 'loading' }
  | { key: string; status: 'success'; data: Assessment | Recommendations }
  | { key: string; status: 'error'; error: unknown }
const tenure = ['owner', 'tenant', 'oral-lessee', 'sharecropper', 'other']
const categories = ['small', 'marginal', 'farmer-self-help-group', 'farmer-joint-liability-group', 'other']
const units = ['ha', 'acre', 'm2'] as const
const profileFields: RuleField[] = ['residence_state', 'farm_state', 'crop', 'landholding_hectares']

function parseAnswers(draft: Draft, fields: RuleField[]): { facts: Facts; errors: Partial<Record<RuleField, string>> } {
  const facts: Facts = {}
  const errors: Partial<Record<RuleField, string>> = {}
  for (const field of fields) {
    const value = draft[field]?.value.trim()
    if (!value || value === 'prefer_not') continue
    switch (field) {
      case 'age_years': {
        const age = Number(value)
        if (/^\d{1,3}$/.test(value) && age <= 130) facts.age_years = age
        else errors[field] = 'invalid_age'
        break
      }
      case 'landholding_hectares': {
        const area = Number(value)
        const unit = units.find((item) => item === draft.area_unit?.value) ?? 'ha'
        if (/^(?:\d{1,10}(?:\.\d{1,8})?|\.\d{1,8})$/.test(value) && area > 0 && area <= 1_000_000_000) {
          facts.landholding = { amount: area, unit }
        } else errors[field] = 'invalid_area'
        break
      }
      case 'income_taxpayer':
      case 'irrigation_available':
        if (value === 'yes' || value === 'no') facts[field] = value === 'yes'
        break
      case 'crop':
      case 'scheme_participation': {
        if (field === 'scheme_participation' && value.toLowerCase() === 'none') {
          facts.scheme_participation = []
          break
        }
        const entries = value.split(',').map((item) => item.trim()).filter(Boolean)
        if (entries.length > 0 && entries.length <= 12 && entries.every((item) => field === 'crop'
          ? item.length <= 50 && !/\d{8,}/.test(item)
          : /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(item) && item.length <= 72)) {
          facts[field] = entries
        } else errors[field] = 'invalid_list'
        break
      }
      default:
        facts[field] = value
    }
  }
  return { facts, errors }
}

function AssessmentAnswer({ answer, showExplanation }: { answer: Assessment; showExplanation: boolean }) {
  const { t, language, locale } = useLocale('schemes')
  const pending = answer.conditions.filter((condition) => condition.state === 'official_verification')
  const official = pending.filter((condition) => condition.role !== 'exclusion')
  const exclusions = pending.filter((condition) => condition.role === 'exclusion')
  const intake = answer.freshness.application_status === 'closed' ? 'assessment_closed'
    : answer.freshness.application_status === 'no_direct_application' ? 'assessment_service'
    : answer.freshness.application_status !== 'open' ? 'assessment_intake' : undefined
  return <div className="grid gap-3">
    {showExplanation && <p>{t('result_explain_' + answer.state)}</p>}
    <SchemeStatus status={answer.scheme_status} freshness={answer.freshness} />
    <p className="text-xs text-muted">{t('verified_on', { date: formatDay(answer.last_verified, locale) })}</p>
    {intake && <p className="text-sm text-muted">{t(intake)}</p>}
    <p className="text-sm font-semibold">{t('authority')}</p>
    {answer.missing_fields.length > 0 && <div>
      <p className="text-sm font-semibold">{t('missing_fields')}</p>
      <ul className="list-disc ps-5 text-sm text-muted">{answer.missing_fields.map((field) => <li key={field}>{t('field_' + field)}</li>)}</ul>
    </div>}
    {pending.length > 0 && <div className="grid gap-2 rounded-control border border-line bg-surface p-3 text-sm">
      {official[0] && <div>
        <p className="font-semibold">{t('pending_official')} · {t('official_rule_count', { count: official.length })}</p>
        <p className="text-muted">{(official.find(({ blocks_potential }) => blocks_potential) ?? official[0]).text[language]}</p>
      </div>}
      {exclusions[0] && <div>
        <p className="font-semibold">{t('pending_exclusions')} · {t('official_rule_count', { count: exclusions.length })}</p>
        <p className="text-muted">{(exclusions.find(({ blocks_potential }) => blocks_potential) ?? exclusions[0]).text[language]}</p>
      </div>}
    </div>}
    <Disclosure title={t('view_evidence')}>
      <ConditionEvidence conditions={answer.conditions} sources={answer.sources} />
      <ClaimList rows={answer.limitations} />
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

function EligibilityField({ field, draft, errorKey, onEdit }: {
  field: RuleField; draft: Draft; errorKey?: string; onEdit: (field: DraftField, value: string) => void
}) {
  const { t, language } = useLocale('schemes')
  const value = draft[field]?.value ?? ''
  const origin = draft[field]?.origin
  const error = errorKey ? t(errorKey) : undefined
  const helper = ['age_years', 'landholding_hectares', 'income_taxpayer', 'land_tenure', 'crop', 'scheme_participation'].includes(field)
    ? t('help_' + field) : undefined
  const label = t('field_' + field)
  const element = (() => {
    switch (field) {
      case 'farm_state':
      case 'residence_state':
        return <Select label={label} value={value} onChange={(event) => onEdit(field, event.target.value)}
          options={[{ value: '', label: t('unknown') }, ...stateOptions.map(([value, en, hi]) => ({ value, label: language === 'hi' ? hi : en }))]} />
      case 'land_tenure':
      case 'farmer_category':
        return <Select label={label} helperText={helper} value={value} onChange={(event) => onEdit(field, event.target.value)}
          options={[{ value: '', label: t('unknown') }, ...(field === 'land_tenure' ? tenure : categories)
            .map((value) => ({ value, label: t('option_' + value) }))]} />
      case 'income_taxpayer':
      case 'irrigation_available':
        return <Select label={label} helperText={helper} value={value} onChange={(event) => onEdit(field, event.target.value)}
          options={[{ value: '', label: t('unknown') }, { value: 'yes', label: t('yes') }, { value: 'no', label: t('no') },
            { value: 'prefer_not', label: t('prefer_not') }]} />
      case 'landholding_hectares':
        return <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)] gap-2">
          <Input label={label} helperText={helper} error={error} value={value} inputMode="decimal" maxLength={19}
            onChange={(event) => onEdit(field, event.target.value)} />
          <Select label={t('field_land_unit')} value={draft.area_unit?.value ?? 'ha'}
            options={units.map((unit) => ({ value: unit, label: t('unit_' + unit) }))}
            onChange={(event) => onEdit('area_unit', event.target.value)} />
        </div>
      default:
        return <Input label={label} helperText={helper} error={error} value={value}
          maxLength={field === 'age_years' ? 3 : 240} inputMode={field === 'age_years' ? 'numeric' : 'text'}
          onChange={(event) => onEdit(field, event.target.value)} />
    }
  })()
  return <div className={field === 'income_taxpayer' ? 'min-w-0 sm:col-span-2' : 'min-w-0'} key={field}>
    {element}
    {origin && <p className="mt-1 text-xs font-semibold text-muted">{t(origin === 'profile' ? 'profile_origin' : 'manual_origin')}</p>}
  </div>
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
  const request = useRef<AbortController | null>(null)
  const profile = useRef<AbortController | null>(null)
  const key = mode === 'one' ? selected?.scheme.id ?? 'no-selection' : 'directory'
  const fields = mode === 'one' ? selected?.assessment_fields ?? [] : catalogFields
  const currentResult = result?.key === key ? result : undefined
  const canImport = fields.some((field) => profileFields.includes(field))

  useEffect(() => () => profile.current?.abort(), [])
  useEffect(() => () => request.current?.abort(), [key])

  function invalidate() {
    request.current?.abort()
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
      <div className="scheme-fields grid gap-3 sm:grid-cols-2">{fields.map((field) => <EligibilityField key={field} field={field} draft={draft}
        errorKey={errors[field]} onEdit={edit} />)}</div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!available || (mode === 'one' && !selected)}
          loading={currentResult?.status === 'loading'} loadingText={t('checking')}>
          {t(mode === 'one' ? 'run_check' : 'run_recommend')}
        </Button>
        <Button variant="ghost" onClick={reset}>{t('reset')}</Button>
      </div>
      {currentResult?.status === 'error' && <Alert variant="warning" announcement="polite">
        {t('assessment_failed')}{currentResult.error instanceof ApiError && <ApiErrorReference error={currentResult.error} />}
      </Alert>}
      {currentResult?.status === 'success' && <AssessmentResults data={currentResult.data} onSelect={onSelect} />}
    </form>
  </Card>
}
