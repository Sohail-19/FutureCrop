import { useState } from 'react'
import { Link } from 'react-router'
import type { AssistantHazard, ChatReply, Citation } from '../../api/assistant'
import { Icon } from '../../components/Icon'
import { ModuleEvidenceCards } from '../../components/shared/ModuleEvidenceCards'
import { Alert } from '../../components/ui/Alert'
import { useLocale } from '../../i18n/useLocale'
import { stateOptions } from '../../i18n/indianStates'
import { navigationText } from '../../i18n/navigationText'

const romanWarnings: Record<AssistantHazard, string> = {
  pesticides: 'Dawa ka label padhein aur apne ilaake ke krishi visheshagya se salah lein.',
  fertilizer_dosage: 'Khaad ki matra tay karne se pehle mitti ki jaanch aur sthaniya krishi salah lein.',
  chemical_mixing: 'Rasayan milane ya istemal karne se pehle krishi visheshagya se pushti karein.',
  disease_treatment: 'Ilaaj se pehle apne ilaake ke krishi visheshagya se rog ka kaaran pata karayein.',
  severe_weather: 'IMD ki taaza adhikarik chetavni dekhein.',
  financial_decisions: 'Bechne se pehle sthaniya bhaav, ikai aur kharch ki pushti karein.',
  government_eligibility: 'Paatrata par aakhiri faisla yojana chalane wala vibhag karta hai.',
}

function geographyLabel(geography: Citation['geography'], locale: string) {
  const countryNames = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' })
  const states = geography.states.flatMap((code) => {
    const state = code === 'IN-CT' ? 'IN-CG' : code
    const entry = stateOptions.find(([shortCode]) => state === 'IN-' + shortCode)
    return entry ? [entry[locale === 'hi-IN' ? 2 : 1]] : []
  })
  const countries = geography.countries.flatMap((code) => {
    const name = /^[A-Z]{2}$/.test(code) ? countryNames.of(code) : undefined
    return name ? [name] : []
  })
  return [...new Set([...geography.regions, ...states, ...countries])].join(', ')
}

export function AssistantAnswer({ answer, reviewCitations = [] }: { answer: ChatReply; reviewCitations?: string[] }) {
  const { t, locale } = useLocale('assistant')
  const [expanded, setExpanded] = useState<string>()
  const safety = [...new Set([...answer.safety, ...answer.claims.flatMap((claim) => claim.safety)])]
  const weatherSummary = answer.tool_results
    ?.filter((result) => result.operation.startsWith('weather.'))
    .flatMap((result) => result.summary ? [result.summary] : []).join(' ')
  const tag = answer.language === 'hinglish' ? 'hi-Latn' : answer.language
  const answerLabel = (key: string) => t(key, { lng: answer.language === 'hi' ? 'hi' : 'en' })
  const warningText = (item: AssistantHazard) => answer.language === 'hinglish' ? romanWarnings[item] : answerLabel(item)
  const safetyHeading = answer.language === 'hinglish' ? 'Zaroori savdhani' : answerLabel('safety')
  return (
    <article className="grid gap-3 rounded-panel rounded-es-none border border-line bg-surface px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-bold text-action-ink"><Icon name="assistant" className="size-4" />{t('assistant')}</p>
      {answer.claims.length > 0 && <div className="grid gap-3">
        {answer.claims.map((claim) => (
          <div key={claim.evidence_id} className="grid gap-1">
            <p className="text-xs font-semibold text-muted">{t('summary_label')} · {t(claim.scope === 'matched_region'
              ? 'scope' : claim.scope === 'check_local_applicability' ? 'local_review' : 'general')}</p>
            <p className="text-sm wrap-anywhere" lang={tag}>{claim.text}</p>
            {claim.crops.length > 0 && <p className="text-xs text-muted">{t('crop')} · <span lang="en">{claim.crops.join(', ')}</span></p>}
            <div className="flex flex-wrap gap-1.5">
              {claim.citation_ids.map((id) => <button key={id} type="button"
                className="min-h-11 rounded-control border border-line bg-secondary-soft px-3 text-xs font-semibold text-action-ink"
                aria-expanded={expanded === id}
                onClick={() => setExpanded((current) => current === id ? undefined : id)}>
                {t('source', { count: answer.citations.findIndex((citation) => citation.citation_id === id) + 1 })}
              </button>)}
            </div>
            {claim.limitations.length > 0 && <details className="text-xs text-muted">
              <summary className="min-h-11 cursor-pointer py-3 font-semibold">{t('limitations')}</summary>
              {answer.language !== 'en' && <p className="mb-1">{t('source_language')}</p>}
              <ul lang="en" className="list-disc space-y-1 ps-5">{claim.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
            </details>}
          </div>
        ))}
      </div>}
      {answer.message && (answer.status === 'emergency'
        ? <Alert variant="error"><p lang={tag}>{answer.message}</p></Alert>
        : answer.status === 'safety'
          ? <Alert variant="warning"><p lang={tag}>{answer.message}</p></Alert>
          : <p className="text-sm text-ink" lang={tag}>{answer.message}</p>)}
      {weatherSummary && <p lang={tag} className="text-sm text-ink">{weatherSummary}</p>}
      {!!answer.tool_results?.length && <ModuleEvidenceCards evidence={answer.tool_results} />}
      {answer.missing_inputs.length > 0 && <p className="text-xs text-muted">
        <strong>{t('missing')}</strong>{' · '}{answer.missing_inputs.map((item) => t(item)).join(', ')}
      </p>}
      {safety.length > 0 && !(answer.status === 'safety' && safety.length === 1 && safety[0] === 'fertilizer_dosage') && (
        <div lang={tag} className="border-s-2 border-warning-ink ps-3 text-sm text-ink">
          <p className="font-semibold">{safetyHeading}</p>
          <ul className="list-disc ps-4">{safety.map((item) => <li key={item}>{warningText(item)}</li>)}</ul>
        </div>
      )}
      {answer.module_links.length > 0 && <ul className="flex flex-wrap gap-2">
        {answer.module_links.map(({ module, path }) => (
          <li key={module}><Link to={path} className="inline-flex min-h-11 items-center text-sm font-semibold text-action-ink underline">{navigationText(path, module)}</Link></li>
        ))}
      </ul>}
      {answer.citations.length > 0 && <section className="border-t border-line pt-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-muted">{t('sources')}</h4>
        {answer.citations.map((citation) => (
          <div key={citation.citation_id} className="border-b border-line last:border-0">
            <button type="button" aria-expanded={expanded === citation.citation_id}
              className="flex min-h-11 w-full items-center justify-between gap-2 py-2 text-start text-sm font-semibold text-action-ink"
              onClick={() => setExpanded((current) => current === citation.citation_id ? undefined : citation.citation_id)}>
              <span lang="en">{citation.title}</span>{reviewCitations.includes(citation.citation_id) &&
                <span className="text-xs font-medium text-warning-ink">{t('citation_review')}</span>}<Icon name="chevronDown" className="size-4" />
            </button>
            {expanded === citation.citation_id && <div className="grid gap-1 pb-3 text-xs text-muted">
              <p><span lang="en">{citation.publisher}</span> · {t('verified', {
                date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(citation.verified_on)),
              })}</p>
              <p>{t(citation.verification === 'publisher_page' ? 'direct' : 'indexed')}</p>
              <p>{t('scope')} · {[citation.geography.scope === 'international' && t('international'),
                geographyLabel(citation.geography, locale)].filter(Boolean).join(' · ') || t('region_unknown')}</p>
              {citation.locators.map(({ page, section, heading }) => (
                <p key={JSON.stringify([page, section, heading])}>{[page && t('page', { page }), section, heading].filter(Boolean).join(' · ')}</p>
              ))}
              {citation.review_required && <p>{t('authority_review')}</p>}
              {citation.limitations.length > 0 && <>
                {answer.language !== 'en' && <p>{t('source_language')}</p>}
                <ul lang="en" className="list-disc ps-5">{citation.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
              </>}
              <a href={citation.url} target="_blank" rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-2 font-semibold text-action-ink underline">{t('open_source')}<Icon name="forward" className="size-4" /></a>
            </div>}
          </div>
        ))}
      </section>}
    </article>
  )
}
