import { useCallback, useEffect, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import { calculateMarketDecision } from '../../api/marketAdvanced'
import type { AvailableMarketForecast, MarketDecision, MarketDecisionInput } from '../../api/marketAdvanced'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { MarketExplanation, MarketFacts, MarketMessages, MarketSection, QuoteChoices, QuoteProvenance } from './AdvancedParts'
import { PriceValue } from './MarketParts'
import { marketDate, marketDecimal, marketSeriesLabel } from './marketFormat'
import { fixedText, parseFixed, sameQuote } from './marketFinance'
import type { Quote } from './marketFinance'
import type { BreakEvenEvidence } from './insightRules'

const defaultDraft = { price: '', confirmed: false, quantity: '', wait: '3', storage: '', transport: '', handling: '',
  loss: '', compare: false, source: null as Quote | null }
const expenseFields = ['storage', 'transport', 'handling'] as const

function DecisionResult({ result, days, input }: { result: MarketDecision; days: string; input: MarketDecisionInput }) {
  const { t, locale } = useLocale('market')
  const { amounts } = result
  const money = (value: string | null, unit = 'INR') => value === null ? t('not_reported') : marketDecimal(value, locale) + ' ' + unit
  return <div className="grid gap-3" role="region" aria-label={t('decision_result')}>
    <Alert variant={result.outcome === 'inconclusive' || result.outcome === 'forecast_unavailable' ? 'info' : 'warning'}
      heading={t('outcome_' + result.outcome)} announcement="polite">
      <MarketMessages messages={[result.explanation]} />
    </Alert>
    <p className="text-sm text-muted">{t('decision_window', { count: Number(days) })}</p>
    {amounts.break_even_future_price_inr_per_quintal !== null && <div className="rounded-control border border-line bg-elevated p-3">
      <p className="text-sm font-semibold">{t('break_even')}</p>
      <p className="font-heading text-2xl font-bold tabular-nums wrap-anywhere">{money(amounts.break_even_future_price_inr_per_quintal, t('forecast_price_unit'))}</p>
      <p className="mt-1 text-sm text-muted">{t('decision_break_even_help')}</p>
    </div>}
    <MarketFacts items={[
      [t('sell_now_gross'), money(amounts.sell_now_gross_inr)],
      [t('waiting_expenses'), money(amounts.waiting_cost_inr)],
      [t('remaining_saleable'), money(amounts.sellable_after_wait_quintals, t('quintal'))],
      ...(amounts.future_gross_inr !== null ? [[t('future_gross'), money(amounts.future_gross_inr)] as const] : []),
      ...(amounts.net_difference_inr !== null ? [[t('net_difference'), money(amounts.net_difference_inr)] as const] : []),
      ...(amounts.downside_net_difference_inr !== null ? [[t('downside'), money(amounts.downside_net_difference_inr)] as const] : []),
      ...(amounts.upside_net_difference_inr !== null ? [[t('upside'), money(amounts.upside_net_difference_inr)] as const] : []),
    ]} />
    <MarketExplanation title={t('decision_costs_title')}>
      <MarketFacts items={[
        [t('wait_storage'), money(input.storage_inr)], [t('wait_transport'), money(input.transport_inr)],
        [t('wait_handling'), money(input.handling_inr)], [t('expected_loss'), marketDecimal(input.loss_percent, locale) + '%'],
      ]} />
    </MarketExplanation>
    <MarketMessages messages={result.limitations} />
  </div>
}

export function DecisionMarket({ forecast, quotes, onBreakEven }: {
  forecast: AvailableMarketForecast | undefined; quotes: readonly Quote[]; onBreakEven: (evidence: BreakEvenEvidence | null) => void
}) {
  const { t, locale } = useLocale('market')
  const [draft, setDraft] = useState(defaultDraft)
  const [error, setError] = useState(false)
  const [submitted, setSubmitted] = useState<{ input: MarketDecisionInput; days: string; forecastKey?: string }>()
  const duration = parseFixed(draft.wait, 0, 366n)
  const eligible = forecast && duration === BigInt(forecast.horizon_days) ? forecast : undefined
  const forecastKey = eligible && [eligible.series.series_id, eligible.model_version, eligible.origin, eligible.horizon_days].join('/')
  const active = submitted && (!submitted.forecastKey || submitted.forecastKey === forecastKey) ? submitted : undefined
  const { state, retry } = useApiRequest(useCallback((options: ReadOptions) =>
    active ? calculateMarketDecision(active.input, options) : Promise.resolve(null), [active]))
  const amounts = state.status === 'success' ? state.data?.amounts : undefined
  const quoteSource = draft.source?.source
  useEffect(() => {
    const price = amounts?.break_even_future_price_inr_per_quintal
    onBreakEven(active && price && amounts?.current_price_basis === 'user_entered' ? {
      price, remaining: amounts.sellable_after_wait_quintals, days: Number(active.days), quoteSource,
    } : null)
  }, [active, amounts, onBreakEven, quoteSource])
  const forecastSelected = draft.compare && !!eligible
  const imported = draft.source
  const edit = (changes: Partial<typeof draft>) => {
    setDraft((current) => ({ ...current, ...changes }))
    setSubmitted(undefined)
    setError(false)
  }
  const quote = parseFixed(draft.price, 3)
  const quantity = parseFixed(draft.quantity, 3)
  const loss = parseFixed(draft.loss, 3, 100n)
  const costs = expenseFields.map((field) => parseFixed(draft[field], 3))

  function submit() {
    if (duration === null || duration === 0n || quantity === null || quantity === 0n || loss === null ||
        costs.some((cost) => cost === null) || (draft.compare ? !eligible : quote === null || quote === 0n || !draft.confirmed)) {
      setError(true)
      return
    }
    setError(false)
    setSubmitted({ days: String(duration), forecastKey: forecastSelected ? forecastKey : undefined,
      input: {
        quantity_quintals: fixedText(quantity, 3), loss_percent: fixedText(loss, 3),
        storage_inr: fixedText(costs[0]!, 3), transport_inr: fixedText(costs[1]!, 3), handling_inr: fixedText(costs[2]!, 3),
        ...(forecastSelected && eligible ? { series_id: eligible.series.series_id, horizon_days: eligible.horizon_days } :
          { entered_current_price: { amount: fixedText(quote!, 3), currency: 'INR', price_unit: 'quintal' } }),
      },
    })
  }

  return <MarketSection id="market-decision" title={t('decision_title')}>
    <p className="text-sm text-muted">{t('decision_intro')}</p>
    <div className="grid gap-1 rounded-control border border-line bg-elevated p-3 text-sm">
      <p className="font-semibold">{t(forecastSelected ? 'decision_mode_forecast' : 'decision_mode_manual')}</p>
      {!eligible && <p className="text-muted">{t('decision_manual_only')}</p>}
    </div>
    {!forecastSelected && <QuoteChoices quotes={quotes.filter((quote) => quote.source !== 'forecast')} occupied={!!draft.price.trim()}
      precision={3} decision onImport={(source) => {
        if (!draft.price.trim() && source.unit === 'quintal') edit({ price: source.amount, confirmed: true, source })
      }} />}
    <form className="grid gap-4" noValidate onSubmit={(event) => { event.preventDefault(); submit() }}>
      {(eligible || draft.compare) && <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
        <input type="checkbox" checked={draft.compare} onChange={(event) => edit({ compare: event.target.checked })} />
        {t('compare_eligible')}
      </label>}
      {draft.compare && !eligible && <Alert variant="info">{t('decision_no_matching_forecast')}</Alert>}
      {forecastSelected && eligible && <div className="grid gap-1 text-sm">
        <p className="wrap-anywhere">{marketSeriesLabel(eligible.series, t('not_reported'))}</p>
        <p>{t('current_verified_price')} · <PriceValue value={eligible.latest_observation.modal_price} /> {t('forecast_price_unit')}
          {' · '}{marketDate(eligible.latest_observation.date, locale)}</p>
      </div>}
      <fieldset className="min-w-0 rounded-control border border-line px-3 pb-3">
        <legend className="px-1 text-sm font-semibold">{t('decision_sale_title')}</legend>
        <div className="market-filter-grid mt-1">
          {!draft.compare && <div className="grid gap-1">
            <Input label={t('current_price')} value={draft.price} inputMode="decimal" maxLength={17} required
              onChange={(event) => edit({ price: event.target.value, source: null })} />
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.confirmed} onChange={(event) => edit({ confirmed: event.target.checked })} />
              {t('confirm_inr_quintal')}
            </label>
            {draft.price && <QuoteProvenance quote={draft.source} />}
            {imported && !quotes.some((item) => sameQuote(imported, item)) && <p className="text-sm text-warning-ink">{t('quote_detached')}</p>}
          </div>}
          <Input label={t('sale_quantity')} value={draft.quantity} inputMode="decimal" maxLength={17} required
            onChange={(event) => edit({ quantity: event.target.value })} />
          <Input label={t('wait_days')} value={draft.wait} inputMode="numeric" maxLength={3} required
            onChange={(event) => edit({ wait: event.target.value })} />
        </div>
      </fieldset>
      <fieldset className="min-w-0 rounded-control border border-line px-3 pb-3">
        <legend className="px-1 text-sm font-semibold">{t('decision_costs_title')}</legend>
        <p className="mb-2 text-sm text-muted">{t('decision_cost_help')}</p>
        <div className="market-filter-grid">
          {expenseFields.map((field) => <Input key={field} label={t('wait_' + field)} value={draft[field]}
            inputMode="decimal" required maxLength={17} onChange={(event) => edit({ [field]: event.target.value })} />)}
          <Input label={t('expected_loss')} value={draft.loss} inputMode="decimal" maxLength={7} required
            onChange={(event) => edit({ loss: event.target.value })} />
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" loading={!!active && state.status === 'loading'}
          loadingText={t('decision_loading')}>{t('calculate_decision')}</Button>
        <Button size="sm" variant="ghost" onClick={() => { setDraft(defaultDraft); setSubmitted(undefined); setError(false) }}>
          {t('reset_calculation')}
        </Button>
      </div>
    </form>
    {error && <Alert variant="warning" announcement="polite">{t('decision_invalid')}</Alert>}
    {state.status === 'error' && <ApiErrorState heading={t('decision_error')} error={state.error} onRetry={retry} retryLabel={t('retry')} />}
    {active && state.status === 'success' && state.data && <DecisionResult result={state.data} days={active.days} input={active.input} />}
    <MarketExplanation title={t('formulas_title')}><p>{t('decision_formulas')}</p><p>{t('decision_privacy')}</p></MarketExplanation>
  </MarketSection>
}
