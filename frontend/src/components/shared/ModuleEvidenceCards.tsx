import type { ModuleEvidence } from '../../api/moduleEvidence'
import { useLocale } from '../../i18n/useLocale'

const copy = {
  en: {
    available: 'Available', missing_inputs: 'More information needed', ambiguous: 'Choose a match',
    blocked: 'Unavailable under release rules', unavailable: 'Service unavailable', no_data: 'No matching evidence',
    stale: 'Earlier report or review needed', observed: 'Observation or forecast date', retrieved: 'Retrieved',
    validity: 'Valid until', details: 'Evidence and limitations', unknown: 'Unavailable',
    unverifiedUnit: 'Price unit unverified. Comparisons and conversions are unavailable for this report.',
    'weather.forecast': 'Weather forecast', 'weather.field_operation': 'Field operation',
    'weather.risk_indicators': 'Weather risk indicators', 'crop.catalog': 'Crop catalog',
    'crop.suitability': 'Crop suitability', 'crop.soil_assessment': 'Soil health',
    'crop.fertilizer_guidance': 'Fertilizer guidance', 'crop.model_availability': 'Crop model',
    'market.latest_prices': 'Reported market conditions', 'market.historical_prices': 'Historical movements',
    'market.seasonal_evidence': 'Seasonal evidence', 'market.forecast_availability': 'Forecast status',
    'market.decision': 'Selling decision', 'schemes.catalog': 'Verified schemes',
    'schemes.application_availability': 'Application status', 'schemes.assess_eligibility': 'Eligibility screening',
  },
  hi: {
    available: 'उपलब्ध', missing_inputs: 'और जानकारी चाहिए', ambiguous: 'एक विकल्प चुनें',
    blocked: 'रिलीज़ नियमों के तहत अनुपलब्ध', unavailable: 'सेवा अनुपलब्ध', no_data: 'संगत साक्ष्य नहीं',
    stale: 'पुरानी रिपोर्ट या समीक्षा ज़रूरी', observed: 'अवलोकन या पूर्वानुमान की तारीख', retrieved: 'प्राप्ति',
    validity: 'तक मान्य', details: 'साक्ष्य और सीमाएँ', unknown: 'अनुपलब्ध',
    unverifiedUnit: 'मूल्य इकाई सत्यापित नहीं है। इस रिपोर्ट के लिए तुलना और इकाई परिवर्तन उपलब्ध नहीं हैं।',
    'weather.forecast': 'मौसम पूर्वानुमान', 'weather.field_operation': 'खेत की गतिविधि',
    'weather.risk_indicators': 'मौसम जोखिम संकेतक', 'crop.catalog': 'फसल सूची',
    'crop.suitability': 'फसल उपयुक्तता', 'crop.soil_assessment': 'मृदा स्वास्थ्य',
    'crop.fertilizer_guidance': 'उर्वरक मार्गदर्शन', 'crop.model_availability': 'फसल मॉडल',
    'market.latest_prices': 'दर्ज मंडी भाव', 'market.historical_prices': 'ऐतिहासिक बदलाव',
    'market.seasonal_evidence': 'मौसमवार साक्ष्य', 'market.forecast_availability': 'पूर्वानुमान की स्थिति',
    'market.decision': 'बिक्री निर्णय', 'schemes.catalog': 'सत्यापित योजनाएँ',
    'schemes.application_availability': 'आवेदन स्थिति', 'schemes.assess_eligibility': 'पात्रता जाँच',
  },
}

const calendarDate = /^\d{4}-\d{2}-\d{2}$/
const dateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

export function ModuleEvidenceCards({ evidence }: { evidence: readonly ModuleEvidence[] }) {
  const { locale } = useLocale('common')
  const text = locale === 'hi-IN' ? copy.hi : copy.en
  function time(value: string, zone?: string | null) {
    const isCalendarDate = calendarDate.test(value)
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) return value
    const options: Intl.DateTimeFormatOptions = isCalendarDate
      ? { dateStyle: 'medium', timeZone: 'UTC' }
      : { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
        timeZone: zone ?? 'UTC', timeZoneName: 'short' }
    try {
      return new Intl.DateTimeFormat(locale, options).format(date)
    } catch {
      return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(date)
    }
  }

  function factText(value: string, result: ModuleEvidence) {
    if (!result.operation.startsWith('weather.')) return value
    return value.split(' · ').map((part) => calendarDate.test(part) || dateTime.test(part)
      ? time(part, result.timezone) : part).join(' · ')
  }
  return <ul className="grid min-w-0 gap-2">
    {evidence.map((result) => <li key={result.evidence_id} className="min-w-0 rounded-control border border-line bg-elevated p-3 wrap-anywhere">
      <p className="text-xs font-semibold text-muted">{text[result.operation]} · {text[result.status]}</p>
      <p className="text-sm font-bold text-ink">{result.title}</p>
      {result.observed_at && <p className="text-xs text-muted">{text.observed} · {time(result.observed_at, result.timezone)}</p>}
      <dl className="mt-2 grid gap-1 text-sm">
        {result.facts.slice(0, 3).map((item, index) => <div key={index} className="flex flex-wrap gap-x-2">
          <dt className="text-muted">{factText(item.label, result)}</dt><dd className="font-semibold">{item.value ? factText(item.value, result) : text.unknown}{item.unit && ` ${item.unit}`}</dd>
        </div>)}
      </dl>
      {result.operation === 'market.latest_prices' && result.facts[0]?.unit === null &&
        <p className="mt-1 text-sm text-muted">{text.unverifiedUnit}</p>}
      {!result.facts.length && result.limitations[0] && <p className="mt-1 text-sm text-muted">{result.limitations[0]}</p>}
      <details className="text-xs text-muted">
        <summary className="min-h-11 cursor-pointer py-3.5 font-semibold text-action-ink">{text.details}</summary>
        {result.facts.length > 3 && <dl className="mb-2 grid gap-1">
          {result.facts.slice(3).map((item, index) => <div key={index} className="flex flex-wrap gap-x-2">
            <dt>{factText(item.label, result)}</dt><dd className="font-semibold">{item.value ? factText(item.value, result) : text.unknown}{item.unit && ` ${item.unit}`}</dd>
          </div>)}
        </dl>}
        <p>{text.retrieved} · {time(result.retrieved_at, result.timezone)}{result.freshness && ` · ${result.freshness}`}</p>
        {result.valid_until && <p>{text.validity} · {time(result.valid_until, result.timezone)}</p>}
        {result.limitations.length > 0 && <ul className="my-2 list-disc space-y-1 ps-4">
          {result.limitations.map((item) => <li key={item}>{item}</li>)}
        </ul>}
        {result.sources.map(({ name, url }, index) => url ? <a key={index} href={url} target="_blank" rel="noreferrer"
          className="flex min-h-11 items-center font-semibold text-action-ink underline">{name}</a> : <p key={index}>{name}</p>)}
      </details>
    </li>)}
  </ul>
}
