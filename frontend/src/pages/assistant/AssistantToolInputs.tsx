import type { ChatToolInputs } from '../../api/assistant'
import { Input } from '../../components/ui/Input'
import { useLocale } from '../../i18n/useLocale'
import { AssistantSchemeInputs } from './AssistantSchemeInputs'
import { parseReportedNumber } from '../crop/cropFields'

const copy = {
  en: {
    context: 'Add module details', weather: 'Weather city and state', farm: 'Use my saved farm location for weather',
    privacy: 'Open-Meteo receives the saved coordinates for this request. Coordinates stay out of Gemini and chat history. An explicit place in the question takes priority.',
    commodity: 'Commodity', market: 'Exact market name', district: 'District', variety: 'Variety', grade: 'Grade',
    start: 'History from', end: 'History to', crop: 'Field assessment', state: 'Farm state (name)',
    ph: 'Lab-measured soil pH', soil: 'For full soil-test methods and nutrient inputs, use Crop Intelligence.',
    requestOnly: 'Typed field readings are used for this request and omitted from saved chat.',
  },
  hi: {
    context: 'मॉड्यूल के लिए विवरण जोड़ें', weather: 'मौसम के लिए शहर और राज्य', farm: 'मौसम के लिए सहेजा गया खेत स्थान इस्तेमाल करें',
    privacy: 'इस अनुरोध के लिए सहेजे गए निर्देशांक Open-Meteo को भेजे जाएँगे। निर्देशांक Gemini या चैट इतिहास में नहीं जाएँगे। सवाल में दिया गया स्थान पहले इस्तेमाल होगा।',
    commodity: 'जिंस', market: 'मंडी का सटीक नाम', district: 'जिला', variety: 'किस्म', grade: 'ग्रेड',
    start: 'इतिहास की शुरुआत', end: 'इतिहास की समाप्ति', crop: 'खेत का आकलन', state: 'खेत का राज्य (नाम)',
    ph: 'प्रयोगशाला से मापा मिट्टी का pH', soil: 'मिट्टी जाँच की विधि और पोषक मानों के लिए फसल मॉड्यूल खोलें।',
    requestOnly: 'माप केवल इस अनुरोध के लिए उपयोग होंगे और सहेजी गई चैट में नहीं जाएँगे।',
  },
}

export function AssistantToolInputs({ value, onChange, disabled }: {
  value: ChatToolInputs; onChange: (value: ChatToolInputs) => void; disabled: boolean
}) {
  const { locale } = useLocale('common')
  const text = copy[locale === 'hi-IN' ? 'hi' : 'en']
  const market = value.market
  const site = value.crop_site?.site
  function marketField(key: 'commodity' | 'market' | 'district' | 'variety' | 'grade' | 'start_date' | 'end_date', input: string) {
    const next = { ...market, [key]: input || undefined }
    onChange({ ...value, market: Object.values(next).some(Boolean) ? next : undefined })
  }
  return <details className="rounded-control border border-line bg-surface px-3 text-sm">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold text-action-ink">{text.context}</summary>
    <fieldset disabled={disabled} className="grid gap-2 pb-3">
      <Input label={text.weather} maxLength={80} value={value.weather_location ?? ''}
        onChange={(event) => onChange({ ...value, weather_location: event.target.value || undefined, use_farm_location: undefined })} />
      <label className="flex min-h-11 items-start gap-2">
        <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={!!value.use_farm_location}
          aria-describedby="assistant-location-privacy"
          onChange={(event) => onChange({ ...value, use_farm_location: event.target.checked || undefined,
            weather_location: event.target.checked ? undefined : value.weather_location })} />
        {text.farm}
      </label>
      <p className="text-xs text-muted" id="assistant-location-privacy">{text.privacy}</p>
      <div className="grid gap-2 border-t border-line pt-2 sm:grid-cols-2">
        {(['commodity', 'market', 'district', 'variety', 'grade'] as const).map((key) =>
          <Input key={key} label={text[key]} maxLength={120} value={market?.[key] ?? ''}
            onChange={(event) => marketField(key, event.target.value)} />)}
        <Input label={text.start} type="date" value={market?.start_date ?? ''} onChange={(e) => marketField('start_date', e.target.value)} />
        <Input label={text.end} type="date" min={market?.start_date} value={market?.end_date ?? ''}
          onChange={(e) => marketField('end_date', e.target.value)} />
      </div>
      <div className="grid gap-2 border-t border-line pt-2">
        <p className="font-semibold">{text.crop}</p>
        <Input label={text.state} maxLength={120} value={site?.location?.state ?? ''} onChange={(event) => {
          const state = event.target.value
          const location = state ? { state, source: 'manual' as const } : undefined
          onChange({ ...value, crop_site: location || site?.soil_ph ? { site: { ...site, location } } : undefined })
        }} />
        <Input label={text.ph} type="number" min={0} max={14} step="any" value={site?.soil_ph?.value ?? ''} onChange={(event) => {
          const ph = parseReportedNumber(event.target.value)
          const soil_ph = ph === undefined ? undefined : { value: ph, source: 'laboratory_test' as const }
          onChange({ ...value, crop_site: site?.location || soil_ph ? { site: { ...site, soil_ph } } : undefined })
        }} />
        <p className="text-xs text-muted">{text.requestOnly} {text.soil}</p>
      </div>
      <AssistantSchemeInputs value={value} onChange={onChange} />
    </fieldset>
  </details>
}
