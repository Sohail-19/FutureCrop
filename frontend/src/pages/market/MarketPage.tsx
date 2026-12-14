import { lazy, Suspense, useState } from 'react'
import { getMarketStatus } from '../../api/market'
import type { LatestMarketPrices, MarketHistory, MarketStatus, SeriesSummary } from '../../api/market'
import { getMarketForecastStatus } from '../../api/marketAdvanced'
import type { ForecastStatus } from '../../api/marketAdvanced'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import type { ModuleNavigationItem } from '../../navigation/modules'
import { BackToDashboard } from '../BackToDashboard'
import { ModulePageIntro } from '../ModulePageIntro'
import { DailyMarket } from './DailyMarket'
import { HistoryMarket } from './HistoryMarket'
import { MarketSources } from './MarketParts'
import { marketDate, marketNumber } from './marketFormat'
import type { Quote } from './marketFinance'
import { observedQuote } from './marketFinance'
import type { SelectedReport } from './insightRules'
import './marketLocale'
import './market.css'

const AdvancedMarket = lazy(() => import('./AdvancedMarket'))

const navigation = [
  ['market-availability', 'availability'], ['market-latest', 'latest_title'], ['market-observation', 'details_title'],
  ['market-history', 'history_title'],
  ['market-forecast', 'forecast_title'], ['market-seasonal', 'season_title'],
  ['market-insights', 'insights_title'], ['market-decision', 'decision_title'],
  ['market-profit', 'profit_title'], ['market-sources', 'sources_title'],
] as const

function Availability({ status, forecast }: { status: MarketStatus; forecast?: ForecastStatus }) {
  const { t, locale } = useLocale('market')
  const snapshot = status.snapshot
  return <div className="grid gap-3">
    <h2 id="market-availability" tabIndex={-1} className="font-bold">{t('availability')}</h2>
    <div className="market-availability">
      <Card surface="glass">
        <p className="market-status-label">{t('official_feed')}</p>
        <Badge variant={status.provider === 'responding' ? 'success' : status.provider === 'configured' ? 'info' : 'warning'}>
          {t('provider_' + status.provider)}
        </Badge>
        {status.latest_provider_observation_date && <p className="market-status-detail">{t('latest_reporting_date')} · <time
          dateTime={status.latest_provider_observation_date}>{marketDate(status.latest_provider_observation_date, locale)}</time></p>}
      </Card>
      <Card surface="glass">
        <p className="market-status-label">{t('historical_snapshot')}</p>
        <Badge variant={status.snapshot_state === 'public' ? 'success' : 'info'}>{t('snapshot_' + status.snapshot_state)}</Badge>
        {snapshot?.first_observation_date && snapshot.last_observation_date && <p className="market-status-detail">
          {t('snapshot_dates', { first: marketDate(snapshot.first_observation_date, locale), last: marketDate(snapshot.last_observation_date, locale) })}
        </p>}
        {snapshot && <p className="market-status-detail">{t('verified_snapshot_counts', {
          verified: marketNumber(snapshot.verified_unit_observations, locale), total: marketNumber(snapshot.observation_count, locale),
        })}</p>}
      </Card>
      <Card surface="glass">
        <p className="market-status-label">{t('forecast_readiness')}</p>
        <Badge variant={forecast?.currently_forecastable_models ? 'success' : 'warning'}>{t(forecast?.currently_forecastable_models
          ? 'forecast_some_available' : 'forecast_' + status.forecasting)}</Badge>
        <p className="market-status-detail">{t('forecast_detail')}</p>
      </Card>
    </div>
  </div>
}

export function MarketPage({ module }: { module: ModuleNavigationItem }) {
  const { t } = useLocale('market')
  const { state, retry } = useApiRequest(getMarketStatus)
  const catalog = useApiRequest(getMarketForecastStatus)
  const [historySeries, setHistorySeries] = useState<SeriesSummary | null>(null)
  const [selectedReport, setSelectedReport] = useState<SelectedReport | null>(null)
  const [daily, setDaily] = useState<LatestMarketPrices | null>(null)
  const [history, setHistory] = useState<MarketHistory | null>(null)
  const [historicalQuote, setHistoricalQuote] = useState<Quote | null>(null)
  const status = state.status === 'success' ? state.data : undefined
  const historyAvailable = !!status?.snapshot && (status.snapshot_state === 'local_only' || status.snapshot_state === 'public')
  const officialQuote = selectedReport ? observedQuote('official', selectedReport.row, selectedReport.row.series) : null

  return <div data-domain="market" className="min-w-0">
    <BackToDashboard />
    <ModulePageIntro module={module} description={t('overview_description')} summary={t('overview_scope')} />
    <nav aria-label={t('market_sections')} className="market-section-links mb-4 flex gap-x-3 text-sm font-semibold text-action-ink">
      {navigation.map(([id, label]) => <a key={id} href={'#' + id} className="inline-flex min-h-11 shrink-0 items-center rounded-control px-1 underline underline-offset-4">{t(label)}</a>)}
    </nav>
    <div className="market-workspace">
      <section aria-label={t('availability')}>
        {state.status === 'loading' ? <Card><Spinner label={t('loading_status')} /></Card> :
          state.status === 'error' ? <Card><ApiErrorState heading={t('status_error')} error={state.error} onRetry={retry}
            retryLabel={t('retry')} /></Card> : <Availability status={state.data}
              forecast={catalog.state.status === 'success' ? catalog.state.data : undefined} />}
      </section>
      <DailyMarket providerUnconfigured={status?.provider === 'unconfigured'}
        canCheckHistory={historyAvailable} onHistory={setHistorySeries} onReport={setSelectedReport} onDaily={setDaily} />
      <HistoryMarket status={status} loading={state.status === 'loading'} selected={historySeries} onSelect={setHistorySeries}
        onQuote={setHistoricalQuote} onEvidence={setHistory} />
      <Suspense fallback={<Spinner label={t('advanced_loading')} />}>
        <AdvancedMarket catalog={catalog} historySeries={historySeries} historyAllowed={historyAvailable} research={status?.snapshot_state === 'local_only'}
          selectedReport={selectedReport} daily={daily} history={history}
          reportQuotes={[...(officialQuote ? [officialQuote] : []), ...(historyAvailable && historicalQuote ? [historicalQuote] : [])]} />
      </Suspense>
      <section aria-labelledby="market-sources">
        <Card header={<h2 id="market-sources" tabIndex={-1} className="font-bold">{t('sources_title')}</h2>}>
          <div className="grid gap-3">
            <p className="text-sm text-muted">{t('observation_note')}</p>
            <p className="text-sm text-muted">{t('measure_note')}</p>
            {status?.snapshot && <MarketSources sources={status.snapshot.sources} />}
          </div>
        </Card>
      </section>
    </div>
  </div>
}
