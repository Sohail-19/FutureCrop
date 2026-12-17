import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { Benefit, Claim, Detail, Evaluated, Freshness, SchemeSource, Summary } from '../../api/schemes'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'

import { ApplicationDestinations, SchemeGuidance } from './SchemeGuidance'
import type { Checklist } from './SchemeGuidance'
import { ClaimSources, Disclosure } from './SchemeDisclosure'
import { formatDay } from './formatSchemeDate'

export function SchemeStatus({ status, freshness }: { status: Summary['status']; freshness: Freshness }) {
  const { t } = useLocale('schemes')
  return <dl className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
    <div className="grid min-w-0 justify-items-start gap-0.5">
      <dt className="text-muted">{t('program')}</dt>
      <dd><Badge variant={status === 'active' ? 'info' : 'warning'}>{t('status_' + status)}</Badge></dd>
    </div>
    <div className="grid min-w-0 justify-items-start gap-0.5">
      <dt className="text-muted">{t('application')}</dt>
      <dd><Badge variant={freshness.application_status === 'open' ? 'success' : 'neutral'}>{t('window_' + freshness.application_status)}</Badge></dd>
    </div>
  </dl>
}

export function SchemeVerification({ date, freshness }: { date: string; freshness: Freshness }) {
  const { t, locale } = useLocale('schemes')
  return <div className="grid gap-1 text-xs text-muted wrap-anywhere">
    <p><time dateTime={date}>{t('verified_on', { date: formatDay(date, locale) })}</time></p>
    {freshness.information_review_required && <p className="font-semibold text-warning-ink">{t('review_note')}</p>}
  </div>
}

export function SchemeBenefit({ benefit, showKind = true }: { benefit: Benefit; showKind?: boolean }) {
  const { t, language, locale } = useLocale('schemes')
  const formatted = benefit.amount === null || !benefit.basis || !benefit.unit ? undefined :
    new Intl.NumberFormat(locale, benefit.unit === 'INR'
      ? { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }
      : { style: 'percent', maximumFractionDigits: 2 }).format(Number(benefit.amount) / (benefit.unit === 'percent' ? 100 : 1))
  return <div className="grid gap-0.5 wrap-anywhere">
    {showKind && <p className="text-xs font-semibold text-muted">{t('kind_' + benefit.kind)}</p>}
    {formatted && benefit.basis && <p className="font-semibold">{formatted} <span className="text-sm font-normal text-muted">{t('basis_' + benefit.basis)}</span></p>}
    <p className="text-sm">{benefit.text[language]}</p>
    {benefit.kind === 'credit_facility' && <p className="text-xs font-medium text-muted">{t('credit_qualification')}</p>}
  </div>
}

export function ClaimList({ rows }: { rows: readonly Claim[] }) {
  const { language } = useLocale('schemes')
  if (!rows.length) return null
  return <ul className="grid list-disc gap-2 ps-5 wrap-anywhere">{rows.map((row) => <li key={row.text.en}>{row.text[language]}</li>)}</ul>
}

export function Sources({ sources }: { sources: SchemeSource[] }) {
  const { t, locale } = useLocale('schemes')
  return <ul className="grid list-disc gap-3 ps-5">{sources.map((source) => <li key={source.id} className="wrap-anywhere">
    <a className="scheme-link" href={source.url} rel="noreferrer" target="_blank">{source.title}</a>
    <p className="text-muted">{source.publisher} · {source.geography} · {source.language.toUpperCase()}</p>
    <p className="text-muted">{t('verified_on', { date: formatDay(source.verified_on, locale) })}
      {source.published_on && ' · ' + t('published', { date: formatDay(source.published_on, locale) })}
      {source.effective_on && ' · ' + t('effective', { date: formatDay(source.effective_on, locale) })}
    </p>
    {source.guideline_version && <p className="text-muted">{source.guideline_version}</p>}
  </li>)}</ul>
}

export function SchemeDetailCard({ detail, onCheck, bookmark, marks, onMark, onClear }: {
  detail: Detail; onCheck: () => void; bookmark?: ReactNode; marks: Checklist
  onMark: (key: string, value: boolean) => void; onClear: () => void
}) {
  const { t, language, locale } = useLocale('schemes')
  const { scheme, freshness } = detail
  const { eligibility, application_window: window } = scheme
  const exclusions = [...new Map([...eligibility.exclusions, ...scheme.explicit_exclusions].map((claim) => [claim.text.en, claim])).values()]
  return <Card className="scheme-detail">
    <div className="grid gap-4">
      <header className="grid gap-2">
        <p className="text-sm font-semibold text-action-ink">{t('scope_' + scheme.scope)} · {t('category_' + scheme.category)}</p>
        <h3 className="text-xl font-bold wrap-anywhere">{scheme.name[language]}</h3>
        {scheme.official_name !== scheme.name[language] && <p className="text-sm text-muted wrap-anywhere">{scheme.official_name}</p>}
        <p className="text-sm text-muted">{scheme.department[language]}</p>
        <SchemeStatus status={scheme.status} freshness={freshness} />
        <SchemeVerification date={scheme.last_verified} freshness={freshness} />
      </header>
      <div className="flex flex-wrap gap-2">
        <Link className="scheme-action" to={{ hash: '#scheme-assessment' }} onClick={onCheck}>{t('check_scheme')}</Link>
        {bookmark}
      </div>
      <section aria-label={t('overview_benefits')} className="grid gap-3 rounded-control border border-line bg-elevated p-3 wrap-anywhere">
        <h4 className="font-bold">{t('overview_benefits')}</h4>
        <p className="text-sm">{scheme.description.text[language]}</p>
        <p className="text-sm text-muted"><strong>{t('region')}</strong> · {scheme.geography.text[language]}</p>
        {scheme.benefits.map((benefit) => <SchemeBenefit key={benefit.text.en} benefit={benefit} />)}
        <div className="text-sm"><p className="font-semibold">{t('beneficiaries')}</p><ClaimList rows={scheme.beneficiaries} /></div>
      </section>
      <div className="grid gap-3">
        {(exclusions.length > 0 || scheme.limitations.length > 0) && <div className="grid gap-2 border-s-2 border-warning-ink ps-3 text-sm">
          {exclusions.length > 0 && <div><h4 className="font-semibold">{t('exclusion')}</h4><ClaimList rows={exclusions} /></div>}
          {scheme.limitations.length > 0 && <div><h4 className="font-semibold">{t('limitations')}</h4><ClaimList rows={scheme.limitations} /></div>}
        </div>}
        <Disclosure title={t('eligibility')}>
          {eligibility.required.length > 0 && <div><h4 className="font-semibold">{t('required')}</h4><ClaimList rows={eligibility.required} /></div>}
          {eligibility.alternatives.map((group) => <div key={group[0].text.en}>
            <h4 className="font-semibold">{t('alternative')}</h4><ClaimList rows={group} />
          </div>)}
          {(eligibility.official_checks.length || eligibility.unknown_information.length) > 0 &&
            <div><h4 className="font-semibold">{t('official_check')}</h4><ClaimList rows={[...eligibility.official_checks, ...eligibility.unknown_information]} /></div>}
        </Disclosure>
        <SchemeGuidance detail={detail} marks={marks} onMark={onMark} onClear={onClear}
          availability={<div className="grid gap-3 rounded-control border border-line p-3 text-sm wrap-anywhere">
            <h4 className="font-bold">{t('application_availability')}</h4>
            <dl className="grid gap-2 sm:grid-cols-2">
              <div><dt className="font-semibold">{t('program')}</dt><dd className="text-muted">{scheme.status_note.text[language]}</dd></div>
              <div><dt className="font-semibold">{t('application')}</dt><dd className="text-muted">{window.text[language]}</dd>
                {window.starts_on && <dd><time dateTime={window.starts_on}>{t('opens', { date: formatDay(window.starts_on, locale) })}</time></dd>}
                {window.ends_on && <dd><time dateTime={window.ends_on}>{t('ends_application', { date: formatDay(window.ends_on, locale) })}</time></dd>}
              </div>
            </dl>
            <ApplicationDestinations scheme={scheme} />
          </div>} />
        <Disclosure title={t('sources')}>
          {scheme.effective_from && <p>{t('effective', { date: formatDay(scheme.effective_from, locale) })}</p>}
          {scheme.effective_until && <p>{t('through', { date: formatDay(scheme.effective_until, locale) })}</p>}
          <p>{t('review_due', { date: formatDay(freshness.review_due_on, locale) })}</p>
          <Sources sources={scheme.sources} />
        </Disclosure>
      </div>
    </div>
  </Card>
}

export function AlternativeRoutes({ conditions }: { conditions: Evaluated[] }) {
  const { t, locale } = useLocale('schemes')
  const groups = new Map<number, Evaluated[]>()
  for (const condition of conditions) {
    if (condition.role !== 'alternative' || condition.alternative_group === null) continue
    const group = groups.get(condition.alternative_group)
    if (group) group.push(condition)
    else groups.set(condition.alternative_group, [condition])
  }
  if (!groups.size) return null
  const number = new Intl.NumberFormat(locale)
  return <section aria-label={t('screen_alternative_routes')} className="grid gap-2 rounded-control border border-line bg-surface p-3 text-sm">
    <p className="font-semibold">{t('screen_alternative_routes')}</p>
    <p className="text-muted">{t('screen_alternative_help')}</p>
    <ul className="grid gap-2">
      {[...groups].map(([group, routes]) => {
        const matched = routes.filter(({ state }) => state === 'satisfied')
        const unmatched = routes.filter(({ state }) => state === 'not_satisfied').length
        const status = matched.length ? 'matched' : unmatched === routes.length ? 'unmatched' : 'pending'
        return <li className="grid gap-1.5 border-t border-line pt-2 wrap-anywhere" key={group}>
          <div className="flex flex-wrap items-center gap-2">
            {groups.size > 1 && <p className="font-medium">{t('group_label', { number: number.format(group) })}</p>}
            <Badge variant={status === 'matched' ? 'success' : 'warning'}>{t('screen_route_group_' + status)}</Badge>
          </div>
          <ClaimList rows={matched} />
          {matched.length > 0 && unmatched > 0 && <p className="text-muted">{t('screen_other_route', {
            count: unmatched, amount: number.format(unmatched),
          })}</p>}
          {matched.length > 0 && routes.some(({ state }) => state === 'missing') &&
            <p className="text-muted">{t('screen_route_unanswered')}</p>}
        </li>
      })}
    </ul>
  </section>
}

function conditionLabel({ role, state }: Evaluated) {
  if (state === 'satisfied' || state === 'not_satisfied') {
    if (role === 'exclusion') return state === 'satisfied' ? 'exclusion_matched' : 'exclusion_unmatched'
    if (role === 'alternative') return state === 'satisfied' ? 'screen_route_matched' : 'screen_route_not_matched'
  }
  return 'condition_' + state
}

export function ConditionEvidence({ conditions, sources }: { conditions: Evaluated[]; sources: SchemeSource[] }) {
  const { t, language } = useLocale('schemes')
  return <ul className="grid gap-2">{conditions.map((condition) => {
    const label = conditionLabel(condition)
    const variant = condition.state === 'missing' || condition.state === 'official_verification' ? 'warning'
      : label === 'exclusion_matched' || (condition.role === 'required' && condition.state === 'not_satisfied') ? 'error'
        : label === 'screen_route_not_matched' ? 'neutral' : 'info'
    const role = condition.alternative_group ? t('group_label', { number: condition.alternative_group }) : t(condition.role)
    return <li className="min-w-0 rounded-control border border-line p-3 wrap-anywhere" key={role + condition.text.en}>
      <p className="mb-1 text-xs text-muted">{role}</p><Badge variant={variant}>{t(label)}</Badge>
      <p className="mt-2">{condition.text[language]}</p>
      {condition.blocks_potential && <p className="mt-1 text-sm text-muted">{t('pending_mandatory')}</p>}
      <ClaimSources claim={condition} sources={sources} />
    </li>
  })}</ul>
}
