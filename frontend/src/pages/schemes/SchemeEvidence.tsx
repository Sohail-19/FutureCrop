import type { ReactNode } from 'react'
import type { Benefit, Claim, Detail, Evaluated, Freshness, SchemeSource, Summary } from '../../api/schemes'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'

import { formatDay } from './formatSchemeDate'

export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return <details className="scheme-disclosure min-w-0 rounded-control border border-line">
    <summary className="min-h-11 cursor-pointer rounded-control px-3 py-2.5 font-semibold wrap-anywhere">{title}</summary>
    <div className="grid gap-3 border-t border-line px-3 py-3 text-sm">{children}</div>
  </details>
}

export function SchemeStatus({ status, freshness }: { status: Summary['status']; freshness: Freshness }) {
  const { t } = useLocale('schemes')
  return <div className="flex flex-wrap gap-2 text-sm">
    <Badge variant={status === 'active' && !freshness.information_review_required ? 'info' : 'warning'}>
      {t('status_' + status)}
    </Badge>
    <Badge variant={freshness.application_status === 'open' ? 'success' : 'neutral'}>
      {t('window_' + freshness.application_status)}
    </Badge>
  </div>
}

export function SchemeBenefit({ benefit, showKind = true }: { benefit: Benefit; showKind?: boolean }) {
  const { t, language, locale } = useLocale('schemes')
  const amount = benefit.amount !== null && Number(benefit.amount)
  const formatted = amount === false || !benefit.basis ? undefined : new Intl.NumberFormat(locale, benefit.unit === 'INR'
    ? { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }
    : { style: 'percent', maximumFractionDigits: 2 }).format(benefit.unit === 'percent' ? amount / 100 : amount)
  return <div className="grid gap-0.5 wrap-anywhere">
    {showKind && <p className="text-xs font-semibold text-muted">{t('kind_' + benefit.kind)}</p>}
    {formatted && benefit.basis && <p className="font-semibold">{formatted} <span className="text-sm font-normal text-muted">{t('basis_' + benefit.basis)}</span></p>}
    <p className="text-sm">{benefit.text[language]}</p>
  </div>
}

export function ClaimList({ rows }: { rows: readonly Claim[] }) {
  const { language } = useLocale('schemes')
  if (!rows.length) return null
  return <ul className="grid list-disc gap-2 ps-5">{rows.map((row) => <li key={row.text.en}>{row.text[language]}</li>)}</ul>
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

export function SchemeDetailCard({ detail, onCheck }: { detail: Detail; onCheck: () => void }) {
  const { t, language, locale } = useLocale('schemes')
  const { scheme, freshness } = detail
  const { eligibility, application_window: window } = scheme
  return <Card className="scheme-detail">
    <div className="grid gap-4">
      <header className="grid gap-2">
        <p className="text-sm font-semibold text-muted">{t('scope_' + scheme.scope)} · {t('category_' + scheme.category)}</p>
        <h3 className="text-xl font-bold wrap-anywhere">{scheme.name[language]}</h3>
        {scheme.official_name !== scheme.name[language] && <p className="text-sm text-muted wrap-anywhere">{scheme.official_name}</p>}
        <p className="text-sm text-muted">{scheme.department[language]}</p>
        <SchemeStatus status={scheme.status} freshness={freshness} />
        <p className="text-sm text-muted">{t('verified_on', { date: formatDay(scheme.last_verified, locale) })}</p>
      </header>
      <p>{scheme.description.text[language]}</p>
      <dl className="grid gap-3 text-sm">
        <div><dt className="font-semibold">{t('region')}</dt><dd className="text-muted">{scheme.geography.text[language]}</dd></div>
        <div><dt className="font-semibold">{t('program')}</dt><dd className="text-muted">{scheme.status_note.text[language]}</dd></div>
        <div><dt className="font-semibold">{t('application')}</dt><dd className="text-muted">{window.text[language]}</dd>
          {window.starts_on && <dd>{t('opens', { date: formatDay(window.starts_on, locale) })}</dd>}
          {window.ends_on && <dd>{t('ends_application', { date: formatDay(window.ends_on, locale) })}</dd>}
        </div>
      </dl>
      {freshness.information_review_required && <p className="rounded-control bg-warning-soft px-3 py-2 text-sm text-warning-ink">{t('review_note')}</p>}
      <div className="flex flex-wrap gap-2">
        <a className="scheme-action" href="#scheme-assessment" onClick={onCheck}>{t('check_scheme')}</a>
        <a className="scheme-link inline-flex min-h-11 items-center px-2" href={scheme.information_url} rel="noreferrer" target="_blank">{t('official_info')}</a>
      </div>
      <Disclosure title={t('benefits')}>
        {scheme.benefits.map((benefit) => <SchemeBenefit key={benefit.text.en} benefit={benefit} />)}
        <h4 className="font-semibold">{t('beneficiaries')}</h4><ClaimList rows={scheme.beneficiaries} />
      </Disclosure>
      <Disclosure title={t('eligibility')}>
        {eligibility.required.length > 0 && <div><h4 className="font-semibold">{t('required')}</h4><ClaimList rows={eligibility.required} /></div>}
        {eligibility.alternatives.map((group) => <div key={group[0].text.en}>
          <h4 className="font-semibold">{t('alternative')}</h4><ClaimList rows={group} />
        </div>)}
        {(eligibility.exclusions.length > 0 || scheme.explicit_exclusions.length > 0) &&
          <div><h4 className="font-semibold">{t('exclusion')}</h4><ClaimList rows={[...eligibility.exclusions, ...scheme.explicit_exclusions]} /></div>}
        <div><h4 className="font-semibold">{t('official_check')}</h4><ClaimList rows={[...eligibility.official_checks, ...eligibility.unknown_information]} /></div>
      </Disclosure>
      <Disclosure title={t('documents')}>
        <p className="text-muted">{t('document_note')}</p>
        {scheme.required_documents.length + scheme.conditional_documents.length === 0 && <p>{t('no_docs')}</p>}
        <ClaimList rows={scheme.required_documents} />
        {scheme.conditional_documents.length > 0 && <ul className="grid list-disc gap-2 ps-5">
          {scheme.conditional_documents.map((row) => <li key={row.text.en}>{row.text[language]} <span className="text-muted">{row.when[language]}</span></li>)}
        </ul>}
        <ol className="grid list-decimal gap-2 ps-5">{scheme.application_steps.map((step) => <li key={step.text.en}>{step.text[language]}</li>)}</ol>
        {scheme.application_url
          ? <a className="scheme-link inline-flex min-h-11 items-center" href={scheme.application_url} target="_blank" rel="noreferrer">{t('official_apply')}</a>
          : <p className="text-muted">{t('missing_link')}</p>}
      </Disclosure>
      <Disclosure title={t('sources')}>
        {scheme.effective_from && <p>{t('effective', { date: formatDay(scheme.effective_from, locale) })}</p>}
        {scheme.effective_until && <p>{t('through', { date: formatDay(scheme.effective_until, locale) })}</p>}
        <Sources sources={scheme.sources} />
        <ClaimList rows={scheme.limitations} />
      </Disclosure>
    </div>
  </Card>
}

export function ConditionEvidence({ conditions, sources }: { conditions: Evaluated[]; sources: SchemeSource[] }) {
  const { t, language } = useLocale('schemes')
  return <ul className="grid gap-2">{conditions.map((condition) => {
    const label = condition.role === 'exclusion' && (condition.state === 'satisfied' || condition.state === 'not_satisfied')
      ? condition.state === 'satisfied' ? 'exclusion_matched' : 'exclusion_unmatched'
      : 'condition_' + condition.state
    const source = sources.find((item) => condition.source_ids.includes(item.id))
    const variant = condition.state === 'missing' || condition.state === 'official_verification' ? 'warning'
      : label === 'exclusion_matched' || (condition.role !== 'exclusion' && condition.state === 'not_satisfied') ? 'error' : 'info'
    const role = condition.alternative_group ? t('group_label', { number: condition.alternative_group }) : t(condition.role)
    return <li className="min-w-0 rounded-control border border-line p-3 wrap-anywhere" key={role + condition.text.en}>
      <p className="mb-1 text-xs text-muted">{role}</p><Badge variant={variant}>{t(label)}</Badge>
      <p className="mt-2">{condition.text[language]}</p>
      {source && <a className="scheme-link mt-1 inline-flex min-h-11 items-center text-xs" href={source.url} target="_blank" rel="noreferrer">{source.title}</a>}
    </li>
  })}</ul>
}
