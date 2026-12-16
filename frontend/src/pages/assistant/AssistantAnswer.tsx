import { Link } from 'react-router'
import type { AssistantHazard, ChatReply, Citation } from '../../api/assistant'
import { Icon } from '../../components/Icon'
import { ModuleEvidenceCards } from '../../components/shared/ModuleEvidenceCards'
import { Alert } from '../../components/ui/Alert'
import { useLocale } from '../../i18n/useLocale'
import { stateOptions } from '../../i18n/indianStates'
import { navigationText } from '../../i18n/navigationText'
import { composeAnswer } from './answerComposition'
import { answerSpeech } from './assistantSpeech'
import { VoiceOutput } from './VoiceOutput'
import type { useSpeechPlayback } from './useSpeechPlayback'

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

export function AssistantAnswer({ id, answer, reviewCitations = [], speech, onListen }: {
  id: string
  answer: ChatReply
  reviewCitations?: string[]
  speech: ReturnType<typeof useSpeechPlayback>
  onListen: () => void
}) {
  const { t, locale } = useLocale('assistant')
  const safety = [...new Set([...answer.safety, ...answer.claims.flatMap((claim) => claim.safety)])]
  const { findings, paragraphs } = composeAnswer(answer)
  const tag = answer.language === 'hinglish' ? 'hi-Latn' : answer.language
  const answerLabel = (key: string) => t(key, { lng: answer.language === 'hi' ? 'hi' : 'en' })
  const warningText = (item: AssistantHazard) => answer.language === 'hinglish' ? romanWarnings[item] : answerLabel(item)
  const warnings = answer.status === 'safety' && safety.length === 1 && safety[0] === 'fertilizer_dosage' ? [] : safety
  const narrationId = speech.cloudSupported && !reviewCitations.length ? answer.narration_id : undefined
  const spoken = speech.supported || narrationId ? answerSpeech(answer, warnings.map(warningText)) : []
  const safetyHeading = answer.language === 'hinglish' ? 'Zaroori savdhani' : answerLabel('safety')
  return (
    <article className="grid min-w-0 gap-3 rounded-panel rounded-es-none border border-line bg-surface px-4 py-3 sm:px-5">
      <header className="flex items-start justify-between gap-2">
        <p className="flex min-h-11 items-center gap-2 text-sm font-bold text-action-ink">
          <Icon name="assistant" className="size-4" />{t('assistant')}
        </p>
        {spoken.length > 0 && <VoiceOutput id={id} speech={speech} language={answer.language} text={spoken[0]}
          cloud={!!narrationId && !speech.voiceChoices[answer.language]}
          onPlay={() => { onListen(); speech.play(id, spoken, answer.language, narrationId) }} />}
      </header>
      <div className="grid max-w-prose gap-3 text-sm leading-relaxed wrap-anywhere sm:text-base" lang={tag}>
        {findings.map(({ lead, details, bullets }, index) => <div key={index} className="grid gap-2">
          <p className="font-semibold">{lead}</p>
          {!!bullets?.length && <ul className="list-disc space-y-1 ps-5">
            {bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}
          </ul>}
          {details && <p>{details}</p>}
        </div>)}
        {paragraphs.map((paragraph) => answer.status === 'emergency'
          ? <Alert key={paragraph} variant="error"><p>{paragraph}</p></Alert>
          : answer.status === 'safety'
            ? <Alert key={paragraph} variant="warning"><p>{paragraph}</p></Alert>
            : <p key={paragraph}>{paragraph}</p>)}
      </div>
      {answer.missing_inputs.length > 0 && <p className="text-xs text-muted">
        <strong>{t('missing')}</strong>{' · '}{answer.missing_inputs.map((item) => t(item)).join(', ')}
      </p>}
      {warnings.length > 0 && (
        <div lang={tag} className="border-s-2 border-warning-ink ps-3 text-sm text-ink">
          <p className="font-semibold">{safetyHeading}</p>
          <ul className="list-disc ps-4">{warnings.map((item) => <li key={item}>{warningText(item)}</li>)}</ul>
        </div>
      )}
      {answer.module_links.length > 0 && <ul className="flex flex-wrap gap-2">
        {answer.module_links.map(({ module, path }) => (
          <li key={module}><Link to={path} className="inline-flex min-h-11 items-center text-sm font-semibold text-action-ink underline">{navigationText(path, module)}</Link></li>
        ))}
      </ul>}
      {(answer.citations.length > 0 || !!answer.tool_results?.length) && <details className="border-t border-line pt-1">
        <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-semibold text-action-ink">
          {t('sources')}
        </summary>
        {answer.citations.length > 0 && <ol className="grid list-decimal gap-3 ps-5">
          {answer.citations.map((citation) => (
            <li key={citation.citation_id} className="border-b border-line pb-3 text-sm last:border-0">
              <a href={citation.url} target="_blank" rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-2 font-semibold text-action-ink underline" lang="en">
                {citation.title}<span className="sr-only"> · {t('open_source')}</span><Icon name="forward" className="size-4" />
              </a>
              {reviewCitations.includes(citation.citation_id) && <p className="text-xs text-warning-ink">{t('citation_review')}</p>}
              <div className="grid gap-1 text-xs text-muted">
                <p><span lang="en">{citation.publisher}</span> · {t('verified', {
                  date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(citation.verified_on)),
                })} · {t(citation.verification === 'publisher_page' ? 'direct' : 'indexed')}</p>
                <p>{t('scope')} · {[citation.geography.scope === 'international' && t('international'),
                  geographyLabel(citation.geography, locale)].filter(Boolean).join(' · ') || t('region_unknown')}</p>
                {citation.locators.map(({ page, section, heading }) => (
                  <p key={JSON.stringify([page, section, heading])}>{[page && t('page', { page }), section, heading].filter(Boolean).join(' · ')}</p>
                ))}
                {citation.review_required && <p>{t('authority_review')}</p>}
                {answer.claims.filter((claim) => claim.citation_ids.includes(citation.citation_id)).map((claim) => (
                  <div key={claim.evidence_id} className="mt-1 border-s border-line ps-2">
                    <p>{t(claim.scope === 'matched_region' ? 'scope' : claim.scope === 'check_local_applicability' ? 'local_review' : 'general')}</p>
                    <p>{t('supports_claim')}{' '}
                      <q lang={tag}>{claim.text.slice(0, 44).trimEnd()}…</q>
                    </p>
                    {claim.limitations.length > 0 && <ul lang="en" className="list-disc ps-5">
                      {claim.limitations.map((item) => <li key={item}>{item}</li>)}
                    </ul>}
                  </div>
                ))}
                {citation.limitations.length > 0 && <ul lang="en" className="list-disc ps-5">
                  {citation.limitations.map((item) => <li key={item}>{item}</li>)}
                </ul>}
              </div>
            </li>
          ))}
        </ol>}
        {!!answer.tool_results?.length && <ModuleEvidenceCards evidence={answer.tool_results} />}
      </details>}
    </article>
  )
}
