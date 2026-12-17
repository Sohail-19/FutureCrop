import { useState } from 'react'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { useLocale } from '../../i18n/useLocale'
import { MarketExplanation, MarketFacts, MarketSection, MassSelect, QuoteChoices, QuoteProvenance } from './AdvancedParts'
import { marketDecimal } from './marketFormat'
import { expenseFields, fixedText, parseFixed, profitEstimate, sameQuote } from './marketFinance'
import type { MassUnit, Quote } from './marketFinance'

const blank = {
  crop: '', quantity: '', quantityUnit: '' as MassUnit | '', price: '', priceUnit: '' as MassUnit | '',
  expenses: Object.fromEntries(expenseFields.map((field) => [field, ''])), source: null as Quote | null,
}

export function ProfitCalculator({ quotes }: { quotes: readonly Quote[] }) {
  const { t, locale } = useLocale('market')
  const [draft, setDraft] = useState(blank)
  const [attempted, setAttempted] = useState(false)
  const q = parseFixed(draft.quantity, 3)
  const p = parseFixed(draft.price, 6)
  const costs = expenseFields.map((field) => parseFixed(draft.expenses[field], 2))
  const invalidCost = costs.some((cost, index) => cost === null && draft.expenses[expenseFields[index]].trim() !== '')
  const imported = draft.source
  const detached = imported && !quotes.some((quote) => sameQuote(quote, imported))
  const result = attempted && draft.crop.trim() && q !== null && p !== null && draft.quantityUnit && draft.priceUnit && !invalidCost
    ? profitEstimate(q, draft.quantityUnit, p, draft.priceUnit, costs) : null
  const edit = (changes: Partial<typeof draft>) => {
    setAttempted(false)
    setDraft((current) => ({ ...current, ...changes }))
  }
  const monetary = (amount: bigint | null, unit = 'INR') => amount === null ? t('not_reported') :
    marketDecimal(fixedText(amount), locale) + ' ' + unit
  const percentage = (amount: bigint | null) => amount === null ? t('not_reported') : marketDecimal(fixedText(amount), locale) + '%'

  return <MarketSection id="market-profit" title={t('profit_title')}>
    <p className="text-sm text-muted">{t('profit_intro')}</p>
    <QuoteChoices quotes={quotes} occupied={!!draft.price.trim()} precision={6} onImport={(quote) => {
      if (quote.unit && !draft.price.trim()) edit({ price: quote.amount, priceUnit: quote.unit, source: quote })
    }} />
    <form className="grid gap-4" noValidate onSubmit={(event) => { event.preventDefault(); setAttempted(true) }}>
      <fieldset className="min-w-0 rounded-control border border-line px-3 pb-3">
        <legend className="px-1 text-sm font-semibold">{t('profit_quantity_title')}</legend>
        <div className="market-filter-grid mt-1">
          <Input label={t('crop_name')} value={draft.crop} maxLength={100} required
            error={attempted && !draft.crop.trim() ? t('required_value') : undefined}
            onChange={(event) => edit({ crop: event.target.value })} />
          <Input label={t('harvest_quantity')} value={draft.quantity} inputMode="decimal" maxLength={16} required
            error={attempted && q === null ? t('number_error', { digits: 3 }) : undefined}
            onChange={(event) => edit({ quantity: event.target.value })} />
          <MassSelect label={t('quantity_unit')} value={draft.quantityUnit} onChange={(quantityUnit) => edit({ quantityUnit })} />
        </div>
      </fieldset>
      <fieldset className="min-w-0 rounded-control border border-line px-3 pb-3">
        <legend className="px-1 text-sm font-semibold">{t('profit_price_title')}</legend>
        <div className="market-filter-grid mt-1">
          <Input label={t('selling_price')} value={draft.price} inputMode="decimal" maxLength={20} required
            error={attempted && p === null ? t('number_error', { digits: 6 }) : undefined}
            onChange={(event) => edit({ price: event.target.value, source: null })} />
          <MassSelect label={t('price_unit_confirmation')} value={draft.priceUnit} onChange={(priceUnit) => edit({ priceUnit, source: null })} />
        </div>
        {draft.price && <div className="mt-2"><QuoteProvenance quote={draft.source} /></div>}
        {detached && <p className="mt-2 text-sm text-warning-ink">{t(imported.source === 'forecast' ? 'quote_outdated' : 'quote_detached')}</p>}
      </fieldset>
      <fieldset className="min-w-0 rounded-control border border-line p-3">
        <legend className="px-1 text-sm font-semibold">{t('expenses_title')}</legend>
        <p className="mb-3 text-sm text-muted">{t('expense_omitted_help')}</p>
        <div className="market-filter-grid">{expenseFields.map((field, index) =>
          <Input key={field} label={t('expense_' + field)} value={draft.expenses[field]} inputMode="decimal" maxLength={15}
            error={attempted && costs[index] === null && draft.expenses[field].trim() ? t('number_error', { digits: 2 }) : undefined}
            onChange={(event) => edit({ expenses: { ...draft.expenses, [field]: event.target.value } })} />)}</div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit">{t('calculate_profit')}</Button>
        <Button size="sm" variant="ghost" onClick={() => { setDraft(blank); setAttempted(false) }}>{t('reset_calculation')}</Button>
      </div>
    </form>
    {attempted && !result && <Alert variant="warning" announcement="polite">{t('profit_invalid')}</Alert>}
    {result && <div className="grid gap-3" role="region" aria-label={t('profit_result')}>
      <p className="font-semibold wrap-anywhere">{draft.crop.trim()}</p>
      {result.incomplete && <Alert variant="warning">{t('incomplete_estimate')}</Alert>}
      <div className="rounded-control border border-line bg-elevated p-3">
        <p className="text-sm font-semibold">{t(result.net > 0n ? 'estimated_profit' : result.net < 0n ? 'estimated_loss' : 'estimated_zero')}</p>
        <p className="font-heading text-2xl font-bold tabular-nums wrap-anywhere">{monetary(result.net)}</p>
      </div>
      <MarketFacts items={[
        [t('revenue'), monetary(result.revenue)], [t('total_expenses'), monetary(result.expenses)],
        [t('profit_margin'), percentage(result.margin)],
        [t('return_cost'), percentage(result.returnOnCost)], [t('break_even'), monetary(result.breakEven, 'INR / ' + t(draft.priceUnit))],
      ]} />
      <MarketExplanation title={t('expense_breakdown')}>
        <dl className="grid gap-2 sm:grid-cols-2">
          {expenseFields.map((field, index) => <div key={field} className="flex flex-wrap justify-between gap-2 border-b border-line pb-1">
            <dt>{t('expense_' + field)}</dt><dd>{costs[index] === null ? t('expense_omitted') : monetary(costs[index])}</dd>
          </div>)}
        </dl>
      </MarketExplanation>
    </div>}
    <MarketExplanation title={t('formulas_title')}><p>{t('profit_formulas')}</p><p>{t('unit_conversion')}</p></MarketExplanation>
  </MarketSection>
}
