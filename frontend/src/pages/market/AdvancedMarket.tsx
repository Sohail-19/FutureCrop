import { useCallback, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import type { MarketSeries, SeriesSummary } from '../../api/market'
import { getMarketForecast } from '../../api/marketAdvanced'
import type { ForecastStatus, Horizon } from '../../api/marketAdvanced'
import { useApiRequest } from '../../hooks/useApiRequest'
import { DecisionMarket } from './DecisionMarket'
import { ForecastMarket } from './ForecastMarket'
import type { Quote } from './marketFinance'
import { ProfitCalculator } from './ProfitCalculator'
import { SeasonalMarket } from './SeasonalMarket'

export default function AdvancedMarket({ catalog, historySeries, historyAllowed, research, reportQuotes }: {
  catalog: ReturnType<typeof useApiRequest<ForecastStatus>>
  historySeries: SeriesSummary | null; historyAllowed: boolean; research: boolean; reportQuotes: readonly Quote[]
}) {
  const [selected, setSelected] = useState<string>()
  const [horizon, setHorizon] = useState<Horizon>(3)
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
  const forecast = prediction.state.status === 'success' && prediction.state.data?.status === 'available'
    ? prediction.state.data : undefined
  const quotes: readonly Quote[] = forecast ? [...reportQuotes, {
    source: 'forecast', unit: forecast.price_unit, amount: forecast.predicted_modal_price, date: forecast.target_date,
    commodity: forecast.series.commodity, market: forecast.series.market,
  }] : reportQuotes
  return <>
    <ForecastMarket catalog={catalog} prediction={prediction} seriesOptions={[...seriesOptions.values()]} chosen={chosen}
      history={historySeries} horizon={horizon} onSeries={setSelected} onHorizon={setHorizon} />
    <SeasonalMarket key={historySeries?.series.series_id} series={historySeries?.series} historyAllowed={historyAllowed} research={research} />
    <DecisionMarket forecast={forecast} quotes={quotes} />
    <ProfitCalculator quotes={quotes} />
  </>
}
