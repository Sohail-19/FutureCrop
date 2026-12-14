import { useCallback, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import type { LatestMarketPrices, MarketHistory, MarketSeries, SeriesSummary } from '../../api/market'
import { getMarketForecast } from '../../api/marketAdvanced'
import type { ForecastStatus, Horizon, MarketSeasonality } from '../../api/marketAdvanced'
import { useApiRequest } from '../../hooks/useApiRequest'
import { DecisionMarket } from './DecisionMarket'
import { ForecastMarket } from './ForecastMarket'
import type { Quote } from './marketFinance'
import { MarketInsights } from './MarketInsights'
import type { BreakEvenEvidence, SelectedReport } from './insightRules'
import { ProfitCalculator } from './ProfitCalculator'
import { SeasonalMarket } from './SeasonalMarket'

export default function AdvancedMarket({ catalog, historySeries, historyAllowed, research, reportQuotes, daily, selectedReport, history }: {
  catalog: ReturnType<typeof useApiRequest<ForecastStatus>>
  historySeries: SeriesSummary | null; historyAllowed: boolean; research: boolean; reportQuotes: readonly Quote[]
  daily: LatestMarketPrices | null; selectedReport: SelectedReport | null; history: MarketHistory | null
}) {
  const [selected, setSelected] = useState<string>()
  const [horizon, setHorizon] = useState<Horizon>(3)
  const [seasonal, setSeasonal] = useState<MarketSeasonality | null>(null)
  const [breakEven, setBreakEven] = useState<BreakEvenEvidence | null>(null)
  const models = catalog.state.status === 'success' ? catalog.state.data.models : []
  const seriesOptions = new Map<string, MarketSeries>(models.map(({ series }) => [series.series_id, series]))
  if (historySeries && historyAllowed) seriesOptions.set(historySeries.series.series_id, historySeries.series)
  const preferred = selected ?? historySeries?.series.series_id ?? models[0]?.series.series_id
  const chosen = preferred ? seriesOptions.get(preferred) : undefined
  const model = models.find((entry) => entry.currently_forecastable && entry.series.series_id === chosen?.series_id && entry.horizon_days === horizon)
  const seriesId = model?.series.series_id
  const prediction = useApiRequest(useCallback((options: ReadOptions) =>
    seriesId ? getMarketForecast({ series_id: seriesId, horizon_days: horizon }, options) : Promise.resolve(null),
  [seriesId, horizon]))
  const reply = prediction.state.status === 'success' ? prediction.state.data : null
  const forecast = reply?.status === 'available' ? reply : undefined
  const quotes: readonly Quote[] = forecast ? [...reportQuotes, {
    source: 'forecast', unit: forecast.price_unit, amount: forecast.predicted_modal_price, date: forecast.target_date,
    commodity: forecast.series.commodity, market: forecast.series.market,
  }] : reportQuotes
  return <>
    <ForecastMarket catalog={catalog} prediction={prediction} seriesOptions={[...seriesOptions.values()]} chosen={chosen}
      history={historySeries} horizon={horizon} onSeries={setSelected} onHorizon={setHorizon} />
    <SeasonalMarket key={historySeries?.series.series_id} series={historySeries?.series} historyAllowed={historyAllowed}
      research={research} onEvidence={setSeasonal} />
    <MarketInsights evidence={{ daily, selected: selectedReport, history: historyAllowed ? history : null,
      seasonal: historyAllowed ? seasonal : null, historySeries: historySeries?.series, research, horizon,
      registry: catalog.state.status === 'success' ? catalog.state.data : undefined, forecastSeries: chosen,
      prediction: reply, breakEven }} />
    <DecisionMarket forecast={forecast} quotes={quotes} onBreakEven={setBreakEven} />
    <ProfitCalculator quotes={quotes} />
  </>
}
