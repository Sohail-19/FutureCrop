import { useState } from 'react'
import type { Ref } from 'react'
import { Link } from 'react-router'
import type { CropAssessment, CropCatalog, CropFactor, CropFactorName, CropId, CropSite, SuitabilityResponse } from '../../api/crop'
import { seasons, soilTypes } from '../../api/profiles'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/EmptyState'
import { Spinner } from '../../components/ui/Spinner'
import type { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { cropPlace, cropText } from './cropCopy'
import { AssessmentContext } from './AssessmentContext'
import { fieldEvidenceToReview, rankingExplanation } from './assessmentEvidence'
import type { SessionCropAssessment } from './cropAssessmentContext'

const factorVariants = {
  within_reference: 'success', outside_reference: 'warning', missing_input: 'neutral',
  incompatible_input: 'warning', not_assessed: 'neutral', reference_only: 'info',
} as const

function Score({ score, crop }: { score: number; crop: string }) {
  const { t, locale } = useLocale('crop')
  const formatted = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(score)
  return <div className="grid gap-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <span className="text-sm text-muted">{t('suitability_score')}</span>
      <span className="font-heading text-2xl font-bold tabular-nums">{t('score_out_of_100', { score: formatted })}</span>
    </div>
    <meter aria-label={t('score_meter_label', { crop })} min={0} max={100} value={score} className="crop-score-meter" />
  </div>
}

function FactorDetail({ factor, assessment }: { factor: CropFactor; assessment: CropAssessment }) {
  const { t, locale } = useLocale('crop')
  const { t: common } = useLocale()
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const value = factor.input_value
  let display = t('unknown')
  if (typeof value === 'boolean') display = t(value ? 'well_drained' : 'poor_drainage')
  else if (typeof value === 'number') {
    if (factor.name === 'planting_month' && value >= 1 && value <= 12) {
      display = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, value - 1, 1)))
    } else {
      const unit = factor.name === 'air_temperature_c' ? ' °C' : factor.name === 'rainfall_mm' ? ' mm' : ''
      display = number.format(value) + unit
    }
  } else if (typeof value === 'string') {
    if (factor.name === 'soil_type') display = Object.hasOwn(soilTypes, value) ? common('profile_value_' + value) : t('texture_' + value, { defaultValue: value })
    else if (factor.name === 'season' && Object.hasOwn(seasons, value)) display = common('profile_value_' + value)
    else display = factor.name === 'location' ? cropPlace(value) : value
  }

  const contributes = assessment.score !== null && assessment.coverage.evaluated_factors.includes(factor.name)
  const points = contributes && factor.status === 'within_reference' ? 100 * factor.weight / assessment.coverage.applicable_weight : 0
  const weight = assessment.coverage.applicable_factors.includes(factor.name) ? factor.weight : 0
  return <li className="rounded-control border border-line bg-surface p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h5 className="text-sm font-bold">{t('factor_' + factor.name)}</h5>
      <Badge variant={factorVariants[factor.status]}>{t('factor_status_' + factor.status)}</Badge>
    </div>
    <p className="mt-2 text-sm text-muted wrap-anywhere">{cropText(factor, 'reason', factor.reason)}</p>
    <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
      <div className="min-w-0"><dt className="text-muted">{t('input_and_source')}</dt><dd className="break-words font-semibold">
        {display}{factor.source && ' · ' + t('source_' + factor.source)}</dd></div>
      <div><dt className="text-muted">{t('applied_weight')}</dt><dd className="font-semibold">{weight ? number.format(weight) : t('context_only')}</dd></div>
      <div><dt className="text-muted">{t('score_contribution')}</dt><dd className="font-semibold">
        {contributes ? t('points', { value: number.format(points) }) : t('no_points_calculated')}</dd></div>
    </dl>
  </li>
}

export function SourceLinks({ sources }: { sources: { title: string; url: string }[] }) {
  return <ul className="grid gap-2 text-sm">
    {sources.map((source) => <li key={source.url}><a href={source.url} lang="en"
      className="inline-block min-h-11 content-center wrap-anywhere font-semibold text-action-ink underline underline-offset-3">{source.title}</a></li>)}
  </ul>
}

function EvidenceCount({ item }: { item: CropAssessment }) {
  const { t, locale } = useLocale('crop')
  const number = new Intl.NumberFormat(locale)
  if (!item.coverage.applicable_factors.length) return <p className="text-sm text-muted">{t('no_weighted_coverage')}</p>
  return <p className="text-sm font-semibold">{t('coverage_count', {
    assessed: number.format(item.coverage.evaluated_factors.length), applicable: number.format(item.coverage.applicable_factors.length),
  })}</p>
}

function FieldChecks({ item }: { item: CropAssessment }) {
  const { t } = useLocale('crop')
  const checks = fieldEvidenceToReview(item)
  if (!checks.length) return null
  return <div className="rounded-control border border-line bg-elevated p-3">
    <p className="mb-1 text-sm font-semibold">{t('field_checks')}</p>
    <ul className="list-disc space-y-1 ps-4 text-sm text-muted wrap-anywhere">
      {checks.map((factor) => <li key={factor.name}>
        <strong>{t('factor_' + factor.name)} · {t('factor_status_' + factor.status)}</strong>
        {' '}{cropText(factor, 'reason', factor.reason)}
      </li>)}
    </ul>
  </div>
}

function AssessmentCard({ item }: { item: CropAssessment }) {
  const { t, locale } = useLocale('crop')
  const name = t('crop_' + item.crop)
  const statuses = {
    scored: item.unmatched_conditions.length ? 'warning' : 'success',
    insufficient_information: 'neutral', outside_reference_scope: 'info',
  } as const
  const location = item.factors.find((factor) => factor.name === 'location')
  const groups: { label: string; items: CropFactorName[] }[] = [
    { label: 'matched_conditions', items: item.matched_conditions },
    { label: 'unmatched_conditions', items: item.unmatched_conditions },
    { label: 'missing_evidence', items: item.missing_inputs },
  ]
  return <li className="min-w-0">
    <Card header={<div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="flex min-w-0 items-center gap-2 font-bold wrap-anywhere"><Icon name="crop" className="size-5 shrink-0 text-action-ink" />{name}</h4>
      <Badge variant={statuses[item.status]}>{t('assessment_' + item.status)}</Badge>
    </div>}>
      <div className="grid gap-3">
        {item.score === null ? <p className="text-sm text-muted">{t(item.status === 'outside_reference_scope' ? 'outside_scope_help' : 'no_score_help')}</p> :
          <Score score={item.score} crop={name} />}
        {location && <p className="text-sm text-muted">{cropText(location, 'reason', location.reason)}</p>}
        <EvidenceCount item={item} />
        <FieldChecks item={item} />
        <ul className="list-disc space-y-1 ps-4 text-sm text-muted wrap-anywhere">
          {item.limitations.map((limitation, index) => <li key={limitation}>{cropText(item, 'limitations.' + index, limitation)}</li>)}
        </ul>
        <details className="rounded-control border-t border-line pt-1">
          <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-bold text-action-ink">
            {t('explain_crop', { crop: name })}
          </summary>
          <div className="grid gap-4 pt-2">
            <div className="grid gap-2 lg:grid-cols-3">
              {groups.map(({ label, items }) => items.length > 0 && <div key={label} className="min-w-0 text-sm wrap-anywhere">
                <p className="font-bold">{t(label)}</p>
                <p className="mt-0.5 text-muted">{new Intl.ListFormat(locale).format(items.map((name) => t('factor_' + name)))}</p>
              </div>)}
            </div>
            <ul className="grid gap-2 lg:grid-cols-2">{item.factors.map((factor) => <FactorDetail key={factor.name} assessment={item} factor={factor} />)}</ul>
            <div className="text-sm">
              <h4 className="mb-1.5 font-bold">{t('sources')}</h4><SourceLinks sources={item.sources} />
            </div>
          </div>
        </details>
      </div>
    </Card>
  </li>
}

function Results({ data }: { data: SuitabilityResponse }) {
  const { t, locale } = useLocale('crop')
  const number = new Intl.NumberFormat(locale)
  const [showIndividual, setShowIndividual] = useState(data.ranked_matches.length === 0)
  const singleMatch = data.ranked_matches.length === 1
  const relevant = data.assessments.filter((item) => item.status !== 'outside_reference_scope')
  const outside = data.assessments.filter((item) => item.status === 'outside_reference_scope')
  return <div className="grid gap-5">
    <p role="status" className="sr-only">{t('assessment_ready', { count: data.assessments.length })}</p>
    {data.ranked_matches.length ? <section aria-labelledby="crop-matches" className="grid gap-3">
      <div><h3 id="crop-matches" className="text-lg font-bold">{t('ranked_matches')}</h3>
        <p className="mt-1 text-sm text-muted">{t(singleMatch ? 'ranking_single' : 'ranking_basis')}</p>
        <p className="mt-1 text-sm font-medium">{t('scoring_limitations')}</p></div>
      <ol className={`grid gap-3 ${singleMatch ? 'sm:max-w-xl' : 'sm:grid-cols-2 xl:grid-cols-3'}`}>
        {data.ranked_matches.map(({ crop, score }, index) => <li key={crop} className="min-w-0">
          <Card surface="elevated" className="crop-rank-card h-full">
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              <span className="domain-mark grid size-9 shrink-0 place-items-center rounded-control"><Icon name="crop" /></span>
              <h4 className="grow font-heading text-lg font-bold">{t('crop_' + crop)}</h4>
              <Badge variant="info">{singleMatch ? t('assessment_scored') : t('rank_place', { rank: number.format(index + 1) })}</Badge>
            </div>
            <Score score={score} crop={t('crop_' + crop)} />
            <div className="mt-2 grid gap-1.5">
              {data.assessments.filter((item) => item.crop === crop).map((item) => <div key={crop} className="grid gap-1">
                <EvidenceCount item={item} />
                {item.limitations.map((limit, index) => <p key={limit} className="text-sm text-muted wrap-anywhere">
                  {cropText(item, 'limitations.' + index, limit)}
                </p>)}
                <FieldChecks item={item} />
              </div>)}
              <p className="text-xs text-muted">{t('rank_evidence_limit')}</p>
            </div>
          </Card>
        </li>)}
      </ol>
    </section> : <Alert heading={t('no_ranked_matches')} variant="info">
      <p>{t(rankingExplanation(data))}</p>
      <p className="mt-1">{t('review_field_evidence')}</p>
      <Link to={{ hash: '#crop-fields' }} className="inline-flex min-h-11 items-center rounded-control font-semibold underline">
        {t('field_conditions')}
      </Link>
    </Alert>}
    <details className="rounded-control border border-line bg-surface px-4">
      <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-bold text-action-ink">{t('scoring_method')}</summary>
      <div className="grid gap-2 pb-4 text-sm text-muted"><p>{t('scoring_formula')}</p><p>{t('scoring_weights')}</p>
        <p>{t('scoring_limitations')}</p><p>{t('reference_explanations')}</p>
        <p>{t('rule_version', { version: data.reference_version })}</p></div>
    </details>
    <section aria-labelledby="crop-detail-heading" className="grid gap-3">
      <details open={showIndividual} onToggle={(event) => setShowIndividual(event.currentTarget.open)} className="rounded-control border border-line bg-surface px-3">
        <summary className="min-h-11 cursor-pointer rounded-control py-3 font-semibold text-action-ink">
          <h3 id="crop-detail-heading" className="inline">{t('individual_assessments')}</h3>
        </summary>
        <div className="grid gap-2 pb-3">
          {relevant.length > 0 && <ul className="grid gap-3">{relevant.map((item) => <AssessmentCard key={item.crop} item={item} />)}</ul>}
          {outside.length > 0 && <details className="rounded-control border border-line px-3">
            <summary className="min-h-11 cursor-pointer rounded-control py-3 font-semibold text-action-ink">
              {t('outside_group', { count: outside.length })}
            </summary>
            <p className="mb-3 text-sm text-muted">{t('comparison_scope_note')}</p>
            <ul className="grid gap-2 pb-3">{outside.map((item) => <AssessmentCard key={item.crop} item={item} />)}</ul>
          </details>}
        </div>
      </details>
    </section>
  </div>
}

function comparisonStatus(items: CropAssessment[]) {
  if (items.some(({ status }) => status === 'outside_reference_scope')) return 'outside'
  if (items.some(({ score }) => score === null)) return 'insufficient'
  const first = items[0].coverage.evaluated_factors
  return items.every((item) => first.length === item.coverage.evaluated_factors.length &&
    first.every((factor) => item.coverage.evaluated_factors.includes(factor))) ? 'comparable' : 'different'
}

function Comparison({ data, catalog }: { data: SuitabilityResponse; catalog?: CropCatalog }) {
  const { t, locale } = useLocale('crop')
  const [ids, setIds] = useState<CropId[]>([])
  const selection = ids.flatMap((id) => data.assessments.filter(({ crop }) => crop === id))
  const status = selection.length >= 2 ? comparisonStatus(selection) : undefined
  const number = new Intl.NumberFormat(locale)
  return <Card>
    <fieldset aria-describedby="crop-compare-help" className="min-w-0">
      <legend className="sr-only">{t('compare_crops')}</legend>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <p id="crop-compare-help" className="text-sm text-muted">{t('compare_help')}</p>
        <span className="text-sm font-semibold text-muted">{t('compare_selected', { selected: number.format(ids.length) })}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {data.assessments.map(({ crop }) => {
          const checked = ids.includes(crop)
          return <label key={crop} className={`flex min-h-11 items-center gap-2 rounded-control border px-3 py-1 text-sm wrap-anywhere has-disabled:cursor-not-allowed has-disabled:text-muted ${checked
            ? 'border-[var(--domain-ink)] bg-[var(--domain-background)] font-semibold text-[var(--domain-ink)]'
            : 'border-line bg-surface'}`}>
            <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={checked} disabled={!checked && ids.length === 3}
              onChange={() => setIds((current) => current.includes(crop) ? current.filter((id) => id !== crop) :
                current.length < 3 ? [...current, crop] : current)} />
            {t('crop_' + crop)}
          </label>
        })}
      </div>
    </fieldset>
    {status && <>
      <Alert className="mt-3" variant={status === 'comparable' ? 'info' : 'warning'} announcement="polite">{t('compare_' + status)}</Alert>
      <ul className={`mt-3 grid gap-3 ${selection.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3'}`}>
        {selection.map((item) => {
          const entry = catalog?.crops.find(({ crop }) => crop === item.crop)
          const location = item.factors.find(({ name }) => name === 'location')
          const name = t('crop_' + item.crop)
          return <li key={item.crop} className="crop-comparison-item grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-3 text-sm wrap-anywhere">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="text-base font-bold">{name}</h3>
              <Badge variant={item.score === null ? 'neutral' : 'info'}>{t('assessment_' + item.status)}</Badge>
            </div>
            <div className="grid content-start gap-1.5 border-t border-line pt-2">
              {item.score === null ? <p className="font-semibold">{t('comparison_score_unavailable')}</p> : <Score score={item.score} crop={name} />}
              <EvidenceCount item={item} />
            </div>
            <dl className="grid content-start gap-2">
              {(['season', 'soils'] as const).map((field) => <div key={field}>
                <dt className="font-bold">{t('reference_label_' + field)}</dt>
                <dd>{entry ? cropText(entry, field, entry[field]) : t('unknown')}</dd>
              </div>)}
            </dl>
            <div className="text-muted">
              {location && <p>{cropText(location, 'reason', location.reason)}</p>}
              {item.limitations.length > 0 && <ul className="mt-1 list-disc space-y-1 ps-4">
                {item.limitations.map((limit, index) => <li key={limit}>{cropText(item, 'limitations.' + index, limit)}</li>)}
              </ul>}
            </div>
            <details className="min-w-0 border-t border-line">
              <summary className="min-h-11 cursor-pointer py-3 font-semibold text-action-ink">{t('compare_references')}</summary>
              <dl className="mb-3 grid gap-2">
                {entry && (['temperature', 'water'] as const).map((field) => <div key={field}>
                  <dt className="font-bold">{t('reference_label_' + field)}</dt>
                  <dd>{cropText(entry, field, entry[field])}</dd>
                </div>)}
                {entry?.drainage === true && <div><dt className="font-bold">{t('factor_well_drained')}</dt><dd>{t('well_drained')}</dd></div>}
                {item.factors.filter(({ name, status }) => name !== 'location' && status !== 'reference_only' &&
                  status !== 'not_assessed').map((factor) => <div key={factor.name}>
                    <dt className="font-bold">{t('factor_' + factor.name)}</dt>
                    <dd>{t('factor_status_' + factor.status)} · {cropText(factor, 'reason', factor.reason)}</dd>
                  </div>)}
              </dl>
              <SourceLinks sources={item.sources} />
            </details>
          </li>
        })}
      </ul>
    </>}
  </Card>
}

export function CropResults({ request, site, restored, headingRef, catalog, outdated }: {
  request: ReturnType<typeof useApiRequest<SuitabilityResponse | null>>; site?: CropSite; restored?: SessionCropAssessment
  headingRef: Ref<HTMLHeadingElement>; catalog?: CropCatalog; outdated: boolean
}) {
  const { t } = useLocale('crop')
  const { state, retry } = request
  const data = site && state.status === 'success' ? state.data : restored?.result
  const assessedSite = site ?? restored?.site
  return <>
    <section aria-labelledby="crop-assessment-heading" className="grid gap-3">
      <div><h2 id="crop-assessment-heading" ref={headingRef} tabIndex={-1} className="text-xl font-bold">{t('suitability_assessment')}</h2>
        <p className="mt-1 text-sm text-muted">{t('assessment_intro')}</p></div>
      {assessedSite && <AssessmentContext site={assessedSite} detailed />}
      {restored && <Link to={{ hash: '#crop-fields' }} className="inline-flex min-h-11 w-fit items-center rounded-control text-sm font-semibold text-action-ink underline">
        {t('assessment_enter_new_conditions')}
      </Link>}
      {data ? <Results data={data} /> : !site ? (outdated ? <Alert announcement="polite" heading={t('field_inputs_changed')} variant="info">
        <Link to={{ hash: '#crop-fields' }} className="inline-flex min-h-11 items-center rounded-control underline">{t('field_conditions')}</Link>
      </Alert> : <Card><EmptyState heading={t('choose_conditions')} description={t('choose_conditions_help')} /></Card>) :
        state.status === 'loading' ? <Card><Spinner label={t('assessing')} /></Card> :
          state.status === 'error' && <Card><ApiErrorState heading={t('assessment_error')} error={state.error}
            onRetry={retry} retryLabel={t('retry_assessment')} /></Card>}
    </section>
    <section aria-labelledby="crop-compare-heading" className="grid gap-3">
      <h2 id="crop-compare-heading" tabIndex={-1} className="text-xl font-bold">{t('compare_crops')}</h2>
      {data ? <Comparison data={data} catalog={catalog} /> : <p className="text-sm text-muted">{t('compare_empty')}</p>}
    </section>
  </>
}
