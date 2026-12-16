import { useLocale } from '../../i18n/useLocale'
import { MarketMessages, MarketSection } from './AdvancedParts'
import { MarketSources } from './MarketParts'
import { marketDate, marketDecimal, marketNumber, marketTime } from './marketFormat'
import { buildMarketInsights } from './insightRules'
import type { InsightInputs, MarketInsight } from './insightRules'

import { MarketAIInsights } from './MarketAIInsights'

function InsightCard({ insight }: { insight: MarketInsight }) {
  const { t, locale } = useLocale('market')
  type FactValue = MarketInsight['facts'][number]['value']
  function format(value: FactValue) {
    switch (value.type) {
      case 'amount': return marketDecimal(value.value, locale)
      case 'count': return marketNumber(value.value, locale)
      case 'fraction': return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value.value)
      case 'date': return marketDate(value.value, locale)
      case 'timestamp': return marketTime(value.value, locale)
      case 'months': {
        const formatter = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })
        return new Intl.ListFormat(locale).format(value.value.map((month) => formatter.format(new Date(Date.UTC(2024, month - 1, 1)))))
      }
      case 'years': return new Intl.ListFormat(locale).format(value.value.map(String))
      case 'label': return t(value.value)
      default: return value.value
    }
  }
  function message(entry: MarketInsight['summary']) {
    if (entry.key === 'insight_daily_summary') {
      const { marketCount, commodityCount } = entry.params ?? {}
      if (marketCount?.type === 'count' && commodityCount?.type === 'count') return t(entry.key, {
        markets: t('insight_market_count', { count: marketCount.value, amount: format(marketCount) }),
        commodities: t('insight_commodity_count', { count: commodityCount.value, amount: format(commodityCount) }),
      })
    }
    return t(entry.key, Object.fromEntries(Object.entries(entry.params ?? {}).map(([key, value]) => [key, format(value)])))
  }
  const { period, unit } = insight
  const scope = period && 'days' in period ? t('decision_window', { count: period.days }) : period
    ? period.start === period.end ? marketDate(period.start, locale) :
      t('snapshot_dates', { first: marketDate(period.start, locale), last: marketDate(period.end, locale) })
    : t('insight_no_period')
  const denominator = unit?.unit === 'quintal' ? t('quintal') : unit?.unit
  return <li className="min-w-0">
    <details className="market-insight rounded-control border border-line bg-elevated" data-insight-id={insight.id}>
      <summary className="min-h-11 cursor-pointer rounded-control px-3 py-2.5 wrap-anywhere">
        <span className="mb-1 block text-xs font-semibold text-muted">{t('insight_kind_' + insight.kind)}</span>
        <span className="font-semibold">{message(insight.summary)}</span>
      </summary>
      <div className="grid gap-3 border-t border-line px-3 py-3 text-sm">
        <dl className="grid gap-2 sm:grid-cols-2">
          <div><dt className="text-muted">{t('insight_period')}</dt><dd>{scope}</dd></div>
          <div><dt className="text-muted">{t('insight_attribution')}</dt><dd>{t(insight.attribution)}</dd></div>
          {unit && <div><dt className="text-muted">{t('measurement')}</dt><dd>
            {unit.currency ?? t('unknown')} · {unit.verified && denominator ? denominator : t('unit_unknown')}
          </dd></div>}
          {insight.facts.map((item) => <div key={item.label} className="wrap-anywhere">
            <dt className="text-muted">{t(item.label)}</dt><dd>{format(item.value)}</dd>
          </div>)}
        </dl>
        <MarketSources sources={insight.sources} />
        {insight.limitations.map((limit) => <p key={limit.key} className="text-muted">{message(limit)}</p>)}
        <MarketMessages messages={insight.notices ?? []} />
      </div>
    </details>
  </li>
}

export function MarketInsights({ evidence }: { evidence: InsightInputs }) {
  const { t } = useLocale('market')
  const insights = buildMarketInsights(evidence)
  return <MarketSection id="market-insights" title={t('insights_title')}>
    <p className="text-sm text-muted">{t('insights_intro')}</p>
    {insights.length ? <ul className="grid gap-2 md:grid-cols-2">
      {insights.map((insight) => <InsightCard key={insight.id} insight={insight} />)}
    </ul> : <p className="text-sm text-muted" role="status">{t('insights_empty')}</p>}
    <MarketAIInsights evidence={evidence} />
  </MarketSection>
}
