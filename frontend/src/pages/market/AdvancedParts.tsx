import type { ReactNode } from 'react'
import type { MarketNotice } from '../../api/marketAdvanced'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { marketDate, marketDecimal, marketSeriesLabel } from './marketFormat'
import { massUnits, parseFixed } from './marketFinance'
import type { MassUnit, Quote } from './marketFinance'

export function MarketSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section aria-labelledby={id}><Card header={<h2 id={id} tabIndex={-1} className="text-lg font-bold">{title}</h2>}>
    <div className="grid gap-4">{children}</div>
  </Card></section>
}

export function MarketFacts({ items }: { items: readonly (readonly [string, ReactNode])[] }) {
  return <dl className="market-metrics">
    {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
}

export function MarketMessages({ messages }: { messages: readonly MarketNotice[] }) {
  const { t, language } = useLocale('market')
  return messages.length > 0 && <ul className="grid list-disc gap-1 ps-5 text-sm wrap-anywhere">
    {messages.map((message, index) => {
      const fallback = language === 'hi' ? message.hindi : message.english
      return <li key={message.key + index}>{t('evidence.' + message.key.split('.').at(-1), {
        ...Object.fromEntries(Object.entries(message.params).filter(([key]) => key === 'max_days')),
        defaultValue: fallback,
      })}</li>
    })}
  </ul>
}

export function MarketExplanation({ title, children }: { title: string; children: ReactNode }) {
  return <details className="rounded-control border border-line px-3">
    <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-semibold text-action-ink wrap-anywhere">{title}</summary>
    <div className="grid min-w-0 gap-2 pb-3 text-sm text-muted wrap-anywhere">{children}</div>
  </details>
}

export function MassSelect({ label, value, onChange }: {
  label: string; value: MassUnit | ''; onChange: (unit: MassUnit | '') => void
}) {
  const { t } = useLocale('market')
  return <Select label={label} value={value} options={[{ value: '', label: t('choose_unit') },
    ...massUnits.map((unit) => ({ value: unit, label: t(unit) }))]}
  onChange={(event) => onChange(massUnits.find((unit) => unit === event.target.value) ?? '')} />
}

export function QuoteChoices({ quotes, occupied, precision, decision, onImport }: {
  quotes: readonly Quote[]; occupied: boolean; precision: number; decision?: boolean; onImport: (quote: Quote) => void
}) {
  const { t, locale } = useLocale('market')
  if (!quotes.length) return null
  return <MarketExplanation title={t('import_title')}>
    <p>{t(occupied ? 'import_clear_first' : 'import_helper')}</p>
    {quotes.map((quote) => {
      const eligible = !!quote.unit && (!decision || quote.unit === 'quintal' && quote.source !== 'forecast') &&
        parseFixed(quote.amount, precision) !== null
      return <div key={quote.source} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
        <span className="min-w-0 wrap-anywhere">{t('quote_' + quote.source)} · {marketSeriesLabel(quote.series, t('not_reported'))} · {marketDate(quote.date, locale)}
          {quote.unit && <strong className="block tabular-nums">{marketDecimal(quote.amount, locale)} INR / {t(quote.unit)}</strong>}
          {!eligible && <strong className="block">{t('quote_incompatible')}</strong>}</span>
        <Button size="sm" variant="outline" disabled={!eligible || occupied} onClick={() => onImport(quote)}>
          {t('import_' + quote.source)}
        </Button>
      </div>
    })}
  </MarketExplanation>
}

export function QuoteProvenance({ quote }: { quote: Quote | null }) {
  const { t, locale } = useLocale('market')
  return <p className="text-sm text-muted wrap-anywhere">{quote ? <>{
    t('quote_' + quote.source)} · {marketSeriesLabel(quote.series, t('not_reported'))} · {marketDate(quote.date, locale)}</> : t('quote_manual')}</p>
}
