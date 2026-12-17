import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { generateMarketInsights } from '../../api/moduleEvidence'
import type { InsightSelection, MarketInsightReason } from '../../api/moduleEvidence'
import { ApiError } from '../../api/errors'
import { useAiAcknowledgment } from '../../auth/aiAcknowledgment'
import { AiAcknowledgment } from '../../components/shared/AiAcknowledgment'
import { useAuth } from '../../auth/useAuth'
import type { AuthUser } from '../../auth/useAuth'
import { ModuleEvidenceCards } from '../../components/shared/ModuleEvidenceCards'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { useLocale } from '../../i18n/useLocale'
import type { InsightInputs } from './insightRules'
import { marketDate, marketSeriesLabel } from './marketFormat'
import { MarketUnit } from './MarketParts'

const words = {
  en: {
    heading: 'AI-assisted market insights', choose: 'Select a reported price or an exact historical series to continue.',
    signIn: 'Sign in to generate insights',
    generate: 'Generate AI insights', again: 'Refresh AI insights', busy: 'Checking the selected market evidence…',
    generated: 'Gemini organized these verified statements. FutureCrop supplied the facts and exact values.',
    standard: 'You can still use the standard Market Insights above.',
    insufficient_evidence: 'There is not enough compatible public evidence to generate insights for this selection.',
    quota: 'Gemini has reached its provider quota.',
    request_quota: 'FutureCrop has reached its shared AI request limit.',
    unconfigured: 'AI-assisted Market Insights are not configured on this server.',
    configuration: 'Gemini rejected the server configuration. Check the API key and model access.',
    overloaded: 'Gemini is temporarily overloaded.',
    unavailable: 'FutureCrop could not reach Gemini or complete the provider request.',
    market_unavailable: 'The public market data feed is temporarily unavailable.',
    timeout: 'The request took too long.',
    invalid: 'Gemini returned insights that FutureCrop could not verify.',
    invalid_response: 'The insights service returned an unreadable response.',
    authentication: 'Your session could not be verified. Sign in again to generate insights.',
    busy_request: 'An insights or assistant request is already running for your account.',
    request_failed: 'FutureCrop could not complete the insights request.',
    retry_wait: 'Please wait before trying again.',
    retry: 'Retry AI insights', supplied: 'Additional evidence and availability',
  },
  hi: {
    heading: 'AI-सहायता वाले मंडी विश्लेषण', choose: 'आगे बढ़ने के लिए दर्ज भाव या सटीक ऐतिहासिक शृंखला चुनें।',
    signIn: 'विश्लेषण के लिए साइन इन करें',
    generate: 'AI विश्लेषण बनाएँ', again: 'AI विश्लेषण फिर से बनाएँ', busy: 'चुने हुए मंडी साक्ष्य की जाँच जारी है…',
    generated: 'Gemini ने इन सत्यापित कथनों को क्रम दिया है। तथ्य और सटीक मान FutureCrop ने दिए हैं।',
    standard: 'ऊपर सामान्य मंडी विश्लेषण का उपयोग कर सकते हैं।',
    insufficient_evidence: 'इस चयन का विश्लेषण बनाने के लिए पर्याप्त संगत सार्वजनिक साक्ष्य नहीं मिले।',
    quota: 'Gemini की सेवा सीमा पूरी हो गई है।',
    request_quota: 'FutureCrop के AI अनुरोधों की साझा सीमा पूरी हो गई है।',
    unconfigured: 'इस सर्वर पर AI मंडी विश्लेषण की सेटिंग पूरी नहीं है।',
    configuration: 'Gemini ने सर्वर की सेटिंग स्वीकार नहीं की। API कुंजी और मॉडल की अनुमति जाँचें।',
    overloaded: 'Gemini पर अभी बहुत अधिक अनुरोध हैं।',
    unavailable: 'FutureCrop, Gemini से जुड़ नहीं सका या उसका अनुरोध पूरा नहीं हुआ।',
    market_unavailable: 'सार्वजनिक मंडी डेटा सेवा अभी उपलब्ध नहीं है।',
    timeout: 'अनुरोध में बहुत समय लगा।',
    invalid: 'FutureCrop, Gemini से मिले विश्लेषण की पुष्टि नहीं कर सका।',
    invalid_response: 'विश्लेषण सेवा से पढ़ने योग्य उत्तर नहीं मिला।',
    authentication: 'आपके सत्र की पुष्टि नहीं हुई। विश्लेषण के लिए फिर साइन इन करें।',
    busy_request: 'इस खाते का एक विश्लेषण या सहायक अनुरोध पहले से चल रहा है।',
    request_failed: 'FutureCrop विश्लेषण का अनुरोध पूरा नहीं कर सका।',
    retry_wait: 'फिर कोशिश करने से पहले थोड़ा इंतज़ार करें।',
    retry: 'AI विश्लेषण फिर आज़माएँ', supplied: 'अतिरिक्त साक्ष्य और उपलब्धता',
  },
}

type Notice = MarketInsightReason | 'authentication' | 'busy_request' | 'request_failed' | 'invalid_response'

function requestNotice(error: unknown): Notice {
  if (!(error instanceof ApiError)) return 'request_failed'
  if (error.status === 429) return 'request_quota'
  if (error.status === 409) return 'busy_request'
  if (error.kind === 'timeout' || error.status === 504) return 'timeout'
  if (error.kind === 'invalid_response') return 'invalid_response'
  if (error.kind === 'authentication' || error.status === 401) return 'authentication'
  return 'request_failed'
}

function MarketAIAction({ user, selection, retryAt, onCooldown }: {
  user: AuthUser; selection: InsightSelection; retryAt: number; onCooldown: (until: number) => void
}) {
  const { locale, t } = useLocale('market')
  const language = locale === 'hi-IN' ? 'hi' : 'en'
  const text = words[language]
  const { acknowledged, acknowledge } = useAiAcknowledgment(user.uid)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const [result, setResult] = useState<Awaited<ReturnType<typeof generateMarketInsights>>>()
  const active = useRef<AbortController | null>(null)

  useEffect(() => () => {
    active.current?.abort()
    active.current = null
  }, [])

  async function generate() {
    if (active.current || !acknowledged || retryAt > Date.now()) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setNotice(undefined)
    setResult(undefined)
    try {
      const response = await generateMarketInsights(selection, language, () => user.getIdToken(), {
        signal: controller.signal, timeoutMs: 60_000,
      })
      if (active.current === controller) {
        setResult(response)
        setNotice(response.status === 'no_evidence' ? 'insufficient_evidence'
          : response.status === 'fallback' ? response.reason ?? 'unavailable' : undefined)
        if (response.retry_after_seconds) onCooldown(Date.now() + 1000 * response.retry_after_seconds)
      }
    } catch (error) {
      if (active.current === controller) {
        setNotice(requestNotice(error))
        if (error instanceof ApiError && error.status === 429) {
          onCooldown(Date.now() + 1000 * (error.retryAfterSeconds || 60))
        }
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }

  const selected = result?.selected_evidence_ids.flatMap(
    (id) => result.evidence.filter((item) => item.evidence_id === id),
  ) ?? []
  const remaining = result?.evidence.filter((item) => !result.selected_evidence_ids.includes(item.evidence_id)) ?? []
  return <div className="grid gap-2">
    <AiAcknowledgment acknowledged={acknowledged} acknowledge={acknowledge} />
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" disabled={!acknowledged || !!retryAt} loading={pending} loadingText={text.busy} onClick={() => { void generate() }}>
        {notice ? text.retry : result ? text.again : text.generate}
      </Button>
    </div>
    {pending && <p role="status" className="sr-only">{text.busy}</p>}
    {notice && <Alert variant="warning" announcement="polite" heading={text[notice]}>
      <p>{retryAt ? text.retry_wait + ' ' : ''}{text.standard}</p>
    </Alert>}
    {!notice && !!retryAt && <p role="status" className="text-sm text-muted">{text.retry_wait}</p>}
    {result?.status === 'generated' && <p role="status" className="text-sm font-semibold">{text.generated}</p>}
    {selected.length > 0 && <ModuleEvidenceCards evidence={selected} />}
    {remaining.length > 0 && <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-action-ink">{text.supplied}</summary>
      <ModuleEvidenceCards evidence={remaining} />
    </details>}
    {result && <p className="text-sm text-muted">{t('ai_market_limit')}</p>}
  </div>
}

function MarketAIAccount({ user, selection, intent }: { user: AuthUser; selection?: InsightSelection; intent: string }) {
  const { language } = useLocale('market')
  const [retryAt, setRetryAt] = useState(0)
  useEffect(() => {
    if (!retryAt) return
    const timer = window.setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [retryAt])
  return selection ? <MarketAIAction key={intent} user={user} selection={selection} retryAt={retryAt} onCooldown={setRetryAt} />
    : <p className="text-sm text-muted">{words[language].choose}</p>
}

export function MarketAIInsights({ evidence }: { evidence: InsightInputs }) {
  const { locale, t } = useLocale('market')
  const text = words[locale === 'hi-IN' ? 'hi' : 'en']
  const auth = useAuth()
  const user = auth.status === 'ready' ? auth.user : null
  const report = evidence.selected?.source.public_display === 'attributed_raw' && evidence.selected.source.kind === 'ogd_daily'
    ? evidence.selected.row : undefined
  const selected = report?.series ?? (!evidence.research ? evidence.historySeries ?? evidence.forecastSeries : undefined)
  const window = !evidence.research && evidence.history?.series.series.series_id === selected?.series_id ? evidence.history?.window : undefined
  const selection: InsightSelection | undefined = selected && {
    series_id: selected.series_id, state: selected.state, district: selected.district, market: selected.market,
    commodity: selected.commodity, variety: selected.variety ?? undefined, grade: selected.grade ?? undefined,
    start_date: window?.start_date, end_date: window?.end_date, horizon_days: evidence.horizon,
  }
  const intent = JSON.stringify([selection, report?.observation_date, report?.min_price, report?.modal_price,
    report?.max_price, evidence.historySeries?.series_id, evidence.forecastSeries?.series_id])
  return <section aria-labelledby="market-ai-insights" className="grid gap-3 rounded-control border border-line bg-surface p-3">
    <h3 id="market-ai-insights" className="text-base font-bold">{text.heading}</h3>
    <p className="text-sm text-muted">{t('ai_market_evidence')}</p>
    {selected && <div className="grid gap-1 rounded-control bg-elevated p-2.5 text-sm wrap-anywhere">
      <p className="font-semibold">{marketSeriesLabel(selected, t('not_reported'))}</p>
      {report && <p className="text-muted">{t('ai_report_context')} · <time dateTime={report.observation_date}>{marketDate(report.observation_date, locale)}</time></p>}
      {window && <p className="text-muted">{t('history_display_window', {
        first: marketDate(window.start_date, locale), last: marketDate(window.end_date, locale),
      })}</p>}
      <MarketUnit series={selected} />
    </div>}
    {!user ? <Link to="/login" state={{ returnTo: "/market" }} className="inline-flex min-h-11 items-center font-semibold text-action-ink underline">{text.signIn}</Link>
      : <MarketAIAccount key={user.uid} user={user} selection={selection} intent={intent} />}
  </section>
}
