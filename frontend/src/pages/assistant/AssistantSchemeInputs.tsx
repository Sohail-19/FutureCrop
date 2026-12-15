import { useState } from 'react'
import type { ChatToolInputs } from '../../api/assistant'
import { assessmentFields } from '../../api/schemes'
import type { RuleField } from '../../api/schemes'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { EligibilityField } from '../schemes/EligibilityField'
import { parseAnswers } from '../schemes/profileFacts'
import type { Draft, DraftField } from '../schemes/profileFacts'
import '../schemes/schemesLocale'

const commonSchemes = [
  ['pm-kisan', 'PM-KISAN', 'पीएम किसान'],
  ['pm-kusum', 'PM-KUSUM', 'पीएम कुसुम'],
  ['pm-fasal-bima', 'PM Fasal Bima Yojana', 'प्रधानमंत्री फसल बीमा योजना'],
  ['kisan-credit-card', 'Kisan Credit Card', 'किसान क्रेडिट कार्ड'],
  ['soil-health-card', 'Soil Health Card', 'मृदा स्वास्थ्य कार्ड'],
] as const
const fields: RuleField[] = [...assessmentFields]

export function AssistantSchemeInputs({ value, onChange }: {
  value: ChatToolInputs; onChange: (value: ChatToolInputs) => void
}) {
  const { language, t } = useLocale('schemes')
  const [draft, setDraft] = useState<Draft>({})
  const { errors } = parseAnswers(draft, fields)
  const hindi = language === 'hi'

  function edit(field: DraftField, input: string) {
    const next = { ...draft, [field]: { value: input, origin: 'manual' as const } }
    setDraft(next)
    const { facts } = parseAnswers(next, fields)
    onChange({ ...value, eligibility: facts })
  }

  return <details className="border-t border-line pt-1">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold text-action-ink">
      {hindi ? 'निजी योजना पात्रता जाँच' : 'Private scheme screening'}
    </summary>
    <p className="mb-2 text-xs text-muted">
      {hindi ? 'सवाल में पात्रता पूछें। उत्तर केवल इस अनुरोध की जाँच के लिए हैं। पहचान संख्या या दस्तावेज़ साझा न करें।'
        : 'Ask about eligibility in your question. Answers stay local to this request. Leave out identity numbers and documents.'}
    </p>
    <Select label={hindi ? 'समीक्षित योजना' : 'Reviewed scheme'} value={value.scheme_id ?? ''}
      options={[{ value: '', label: t('unknown') }, ...commonSchemes.map(([value, en, hi]) => ({ value, label: hindi ? hi : en }))]}
      onChange={(event) => {
        setDraft({})
        onChange({ ...value, scheme_id: event.target.value || undefined, eligibility: event.target.value ? {} : undefined })
      }} />
    {value.scheme_id && <div className="my-2 grid gap-2 sm:grid-cols-2">
      {fields.map((field) => <EligibilityField key={field} field={field} draft={draft} errorKey={errors[field]} onEdit={edit} />)}
    </div>}
  </details>
}
