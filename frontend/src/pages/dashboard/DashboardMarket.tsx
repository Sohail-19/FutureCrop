import { useCallback, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import { getLatestMarketPrices, getMarketStatus } from '../../api/market'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import { MarketUnit, PriceValue } from '../market/MarketParts'
import { marketDate, marketTime } from '../market/marketFormat'
import '../market/marketLocale'

function LatestReports({ state, crops }: { state?: string; crops: readonly string[] }) {
  const { t, locale } = useLocale('market')
  const { t: common } = useLocale()
  const request = useApiRequest(useCallback((options: ReadOptions) =>
    getLatestMarketPrices({ state, limit: 6, offset: 0, sort: 'newest' }, options), [state]))
  if (request.state.status === 'loading') return <Spinner label={common('dashboard_loading_market')} />
  if (request.state.status === 'error') return <ApiErrorState heading={common('dashboard_market_unavailable')}
    error={request.state.error} onRetry={request.retry} retryLabel={common('dashboard_retry')} />
  const { records, source, freshness } = request.state.data
  // Prioritize exact commodity names in this bounded provider page. Saved crop text stays on the device.
  const normalized = (name: string) => name.normalize('NFKC').trim().toLowerCase()
  const saved = new Set(crops.map(normalized))
  const relevant = records.filter((row) => saved.has(normalized(row.series.commodity)))
  const other = relevant.length ? records.filter((row) => !saved.has(normalized(row.series.commodity))) : records
  const visible = [...relevant, ...other].slice(0, 3)
  return <div className="grid gap-2">
    {relevant.length > 0 && <p className="text-xs text-muted">{common('dashboard_prioritized_market')}</p>}
    {freshness.cache === 'stale_fallback' && <div><Badge variant="warning">{common('dashboard_stale_market')}</Badge></div>}
    {records.length ? <ul className="grid gap-2">
      {visible.map((row) => <li key={row.series.series_id + ':' + row.observation_date}
        className="grid min-w-0 gap-2 rounded-control border border-line bg-surface px-2.5 py-2 min-[30rem]:grid-cols-[minmax(0,1fr)_minmax(0,.7fr)]">
        <div className="min-w-0 wrap-anywhere">
          <p className="font-semibold">{row.series.commodity}</p>
          <p className="text-xs text-muted">{row.series.market} · {row.series.district} · {row.series.state}</p>
          <p className="text-xs text-muted">{t('variety')}: {row.series.variety ?? t('not_reported')} · {t('grade')}: {row.series.grade ?? t('not_reported')}</p>
          <time className="text-xs text-muted" dateTime={row.observation_date}>{marketDate(row.observation_date, locale)}</time>
        </div>
        <div className="min-w-0 border-t border-line pt-1 min-[30rem]:border-t-0 min-[30rem]:pt-0">
          <p className="text-xs font-semibold text-muted">{t('modal')}</p>
          <p className="font-heading text-lg font-bold tabular-nums wrap-anywhere"><PriceValue value={row.modal_price} /></p>
          <MarketUnit series={row.series} />
        </div>
      </li>)}
    </ul> : <p role="status" className="text-muted">{common('dashboard_no_market_reports')}</p>}
    <p className="text-xs text-muted">
      {source.source_url
        ? <a className="text-action-ink underline" href={source.source_url}>{source.attribution}</a>
        : source.attribution}
      {' · '}{common('dashboard_retrieved')} <time dateTime={freshness.retrieved_at}>{marketTime(freshness.retrieved_at, locale)}</time>
    </p>
  </div>
}

function MarketSummary({ state, crops }: { state?: string; crops: readonly string[] }) {
  const { t } = useLocale()
  const { t: market } = useLocale('market')
  const availability = useApiRequest(getMarketStatus)
  if (availability.state.status === 'loading') return <Spinner label={t('dashboard_loading_market')} />
  if (availability.state.status === 'error') return <ApiErrorState heading={t('dashboard_market_unavailable')}
    error={availability.state.error} onRetry={availability.retry} retryLabel={t('dashboard_retry')} />
  if (availability.state.data.provider === 'unconfigured') return <p role="status">{market('provider_unconfigured')}</p>
  return <LatestReports state={state} crops={crops} />
}

export function DashboardMarket({ state, stateLabel, waiting, crops }: {
  state?: string; stateLabel?: string; waiting: boolean; crops: readonly string[]
}) {
  const { t } = useLocale()
  const [requested, setRequested] = useState(false)
  return <div className="grid gap-2">
    {waiting ? <p className="text-muted">{t('dashboard_loading_farm')}</p> : state || requested ? <>
      <h4 className="font-semibold wrap-anywhere">{stateLabel ? t('dashboard_mandi_in_state', { state: stateLabel }) : t('dashboard_market_feed')}</h4>
      <MarketSummary state={state} crops={crops} />
    </> : <>
      <p className="text-muted">{t('dashboard_market_prompt')}</p>
      <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setRequested(true)}>
        {t('dashboard_load_market')}
      </Button>
    </>}
  </div>
}
