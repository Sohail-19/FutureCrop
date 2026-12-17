import type { MarketPageInfo, MarketPrice, MarketSeries, MarketSource } from '../../api/market'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useLocale } from '../../i18n/useLocale'
import { marketDecimal, priceColumns } from './marketFormat'

export function MarketSources({ sources, compact = false }: { sources: readonly MarketSource[]; compact?: boolean }) {
  const { t } = useLocale('market')
  if (!sources.length) return null
  const unique = new Map(sources.map((source) => [JSON.stringify([source.source_url, source.license_url,
    source.attribution, source.public_display]), source]))
  const links = <ul className="grid gap-2 text-sm">
    {[...unique.values()].map((source) => <li key={source.identifier} className="wrap-anywhere">
      <span className="font-semibold">
        {source.source_url
          ? <a href={source.source_url} className="text-action-ink underline underline-offset-4">{source.attribution}</a>
          : source.attribution}
      </span>
      <p className="mt-1 text-muted">{t('source_' + source.public_display)}
        {source.license_url && <> · <a href={source.license_url} className="text-action-ink underline">{t('source_license')}</a></>}
      </p>
    </li>)}
  </ul>
  return compact ? <details>
    <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-semibold text-action-ink wrap-anywhere">{t('sources_title')}</summary>
    {links}
  </details> : links
}

export function MarketUnit({ series }: { series: MarketSeries }) {
  const { t } = useLocale('market')
  const unit = series.price_unit === 'quintal' ? t('quintal') : series.price_unit
  return <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
    <span className="text-sm font-semibold wrap-anywhere">{series.currency ?? t('unknown')}{series.price_unit_verified && ' / ' + unit}</span>
    <Badge variant={series.price_unit_verified ? 'success' : 'warning'}>{t(series.price_unit_verified ? 'unit_verified' : 'unit_unknown')}</Badge>
  </span>
}

export function PriceValue({ value }: { value: MarketPrice[typeof priceColumns[number]] }) {
  const { t, locale } = useLocale('market')
  return <>{value === null ? t('not_reported') : marketDecimal(value, locale)}</>
}

export function MarketPagination({ info, onPage, previousOffset = Math.max(0, info.offset - info.limit) }: {
  info: MarketPageInfo; onPage: (offset: number) => void; previousOffset?: number
}) {
  const { t } = useLocale('market')
  const next = info.next_offset
  return (info.offset > 0 || info.next_offset !== null || info.truncated) && <div className="grid gap-2">
    <nav aria-label={t('pagination')} className="flex flex-wrap gap-2">
      {previousOffset > 0 && <Button variant="ghost" size="sm" onClick={() => onPage(0)}>{t('first')}</Button>}
      {info.offset > 0 && <Button variant="outline" size="sm" onClick={() => onPage(previousOffset)}>{t('previous')}</Button>}
      {next !== null && <Button variant="outline" size="sm" onClick={() => onPage(next)}>{t('next')}</Button>}
    </nav>
    {info.truncated && <p className="text-sm text-muted">{t('offset_cap')}</p>}
  </div>
}
