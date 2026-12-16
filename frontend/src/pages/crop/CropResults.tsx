import { useState } from 'react'
import type { Ref } from 'react'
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
import { assessmentBlockers, rankingExplanation } from './assessmentEvidence'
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
      <span className="font-heading text-xl font-bold tabular-nums">{t('score_out_of_100', { score: formatted })}</span>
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
      <h4 className="text-sm font-bold">{t('factor_' + factor.name)}</h4>
      <Badge variant={factorVariants[factor.status]}>{t('factor_status_' + factor.status)}</Badge>
    </div>
    <p className="mt-2 text-sm text-muted">{cropText(factor, 'reason', factor.reason)}</p>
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

function AssessmentCard({ item }: { item: CropAssessment }) {
  const { t, locale } = useLocale('crop')
  const name = t('crop_' + item.crop)
  const statuses = {
    scored: item.unmatched_conditions.length ? 'warning' : 'success',
    insufficient_information: 'neutral', outside_reference_scope: 'info',
  } as const
  const location = item.factors.find((factor) => factor.name === 'location')
  const incompleteEvidence = item.status === 'insufficient_information' ? [...assessmentBlockers(item),
    ...item.factors.filter(({ name, status }) => name !== 'location' && status === 'outside_reference')] : []
  const groups: { label: string; items: CropFactorName[] }[] = [
    { label: 'matched_conditions', items: item.matched_conditions },
    { label: 'unmatched_conditions', items: item.unmatched_conditions },
    { label: 'missing_evidence', items: item.missing_inputs },
  ]
  return <li className="min-w-0">
    <Card header={<div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-bold"><Icon name="crop" className="size-5 text-action-ink" />{name}</h3>
      <Badge variant={statuses[item.status]}>{t('assessment_' + item.status)}</Badge>
    </div>}>
      <div className="grid gap-3">
        {item.score === null ? <p className="text-sm text-muted">{t(item.status === 'outside_reference_scope' ? 'outside_scope_help' : 'no_score_help')}</p> :
          <Score score={item.score} crop={name} />}
        {location && <p className="text-sm text-muted">{cropText(location, 'reason', location.reason)}</p>}
        <EvidenceCount item={item} />
        {incompleteEvidence.length > 0 && <ul className="list-disc space-y-1 ps-4 text-sm text-muted">
          {incompleteEvidence.map((factor) => <li key={factor.name}>
            <strong>{t('factor_' + factor.name)} · {t('factor_status_' + factor.status)}</strong>
            {' '}{cropText(factor, 'reason', factor.reason)}
          </li>)}
        </ul>}
        <details className="rounded-control border-t border-line pt-1">
          <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-bold text-action-ink">
            {t('explain_crop', { crop: name })}
          </summary>
          <div className="grid gap-4 pt-2">
        <div className="grid gap-2 lg:grid-cols-3">
          {groups.map(({ label, items }) => items.length > 0 && <div key={label} className="text-sm">
            <p className="font-bold">{t(label)}</p>
            <p className="mt-0.5 text-muted">{new Intl.ListFormat(locale).format(items.map((name) => t('factor_' + name)))}</p>
          </div>)}
        </div>
            <ul className="grid gap-2 lg:grid-cols-2">{item.factors.map((factor) => <FactorDetail key={factor.name} assessment={item} factor={factor} />)}</ul>
            <div className="text-sm">
              <h4 className="mb-1.5 font-bold">{t('sources')}</h4><SourceLinks sources={item.sources} />
            </div>
            <ul className="list-disc space-y-1 ps-4 text-sm text-muted">
              {item.limitations.map((limitation, index) => <li key={limitation}>{cropText(item, 'limitations.' + index, limitation)}</li>)}
            </ul>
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
  const relevant = data.assessments.filter((item) => item.status !== 'outside_reference_scope')
  const outside = data.assessments.filter((item) => item.status === 'outside_reference_scope')
  return <div className="grid gap-5">
    <p role="status" className="sr-only">{t('assessment_ready', { count: data.assessments.length })}</p>
    {data.ranked_matches.length ? <section aria-labelledby="crop-matches" className="grid gap-3">
      <div><h3 id="crop-matches" className="text-lg font-bold">{t('ranked_matches')}</h3>
        <p className="mt-1 text-sm text-muted">{t('ranking_basis')}</p></div>
      <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.ranked_matches.map(({ crop, score }, index) => <li key={crop} className="min-w-0">
          <Card surface="elevated" className="crop-rank-card h-full">
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              <span className="domain-mark grid size-9 shrink-0 place-items-center rounded-control"><Icon name="crop" /></span>
              <p className="grow font-heading text-lg font-bold">{t('crop_' + crop)}</p>
              <Badge variant="success">{t('rank_place', { rank: number.format(index + 1) })}</Badge>
            </div>
            <Score score={score} crop={t('crop_' + crop)} />
            <div className="mt-2 grid gap-1">
              {data.assessments.filter((item) => item.crop === crop).map((item) => <EvidenceCount key={crop} item={item} />)}
              <p className="text-xs text-muted">{t('rank_evidence_limit')}</p>
            </div>
          </Card>
        </li>)}
      </ol>
    </section> : <Alert heading={t('no_ranked_matches')} variant="info">
      {t(rankingExplanation(data))}
    </Alert>}
    <details className="rounded-control border border-line bg-surface px-4">
      <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-bold text-action-ink">{t('scoring_method')}</summary>
      <div className="grid gap-2 pb-4 text-sm text-muted"><p>{t('scoring_formula')}</p><p>{t('scoring_weights')}</p>
        <p>{t('scoring_limitations')}</p><p>{t('rule_version', { version: data.reference_version })}</p></div>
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
  return <Card>
    <fieldset aria-describedby="crop-compare-help" className="min-w-0">
      <legend className="sr-only">{t('compare_crops')}</legend>
      <p id="crop-compare-help" className="mb-2 text-sm text-muted">{t('compare_help')}</p>
      <div className="flex flex-wrap gap-2">
        {data.assessments.map(({ crop }) => {
          const checked = ids.includes(crop)
          return <label key={crop} className="flex min-h-11 items-center gap-2 rounded-control border border-line px-3 text-sm has-disabled:text-muted">
            <input type="checkbox" checked={checked} disabled={!checked && ids.length === 3}
              onChange={() => setIds((current) => current.includes(crop) ? current.filter((id) => id !== crop) :
                current.length < 3 ? [...current, crop] : current)} />
            {t('crop_' + crop)}
          </label>
        })}
      </div>
    </fieldset>
    {selection.length >= 2 && <>
      <p role="status" className="mt-3 text-sm font-semibold">{t('compare_' + comparisonStatus(selection))}</p>
      <ul className={`mt-3 grid gap-3 ${selection.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'}`}>
        {selection.map((item) => {
          const entry = catalog?.crops.find(({ crop }) => crop === item.crop)
          const location = item.factors.find(({ name }) => name === 'location')
          const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
          return <li key={item.crop} className="grid min-w-0 content-start gap-2 rounded-control border border-line p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="text-base font-bold">{t('crop_' + item.crop)}</h3>
              <Badge variant={item.score === null ? 'neutral' : 'info'}>{t('assessment_' + item.status)}</Badge>
            </div>
            {item.score !== null && <p>{t('suitability_score')} · {t('score_out_of_100', { score: number.format(item.score) })}</p>}
            <EvidenceCount item={item} />
            {location && <p className="text-muted">{cropText(location, 'reason', location.reason)}</p>}
            {entry && <dl className="grid gap-2">
              {(['season', 'soils'] as const).map((field) => <div key={field}>
                <dt className="font-bold">{t('reference_label_' + field)}</dt>
                <dd>{cropText(entry, field, entry[field])}</dd>
              </div>)}
            </dl>}
            <details className="border-t border-line">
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
              <ul className="my-2 list-disc ps-4 text-muted">{item.limitations.map((limit, index) =>
                <li key={limit}>{cropText(item, 'limitations.' + index, limit)}</li>)}</ul>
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
      <div><h2 id="crop-assessment-heading" ref={headingRef} tabIndex={-1} className="scroll-mt-40 text-xl font-bold lg:scroll-mt-24">{t('suitability_assessment')}</h2>
        <p className="mt-1 text-sm text-muted">{t('assessment_intro')}</p></div>
      {assessedSite && <AssessmentContext site={assessedSite} />}
      {restored && <a href="#crop-fields" className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-action-ink underline">
        {t('assessment_enter_new_conditions')}
      </a>}
      {data ? <Results data={data} /> : !site ? (outdated ? <Alert announcement="polite" heading={t('field_inputs_changed')} variant="info">
        <a href="#crop-fields" className="inline-flex min-h-11 items-center underline">{t('field_conditions')}</a>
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
