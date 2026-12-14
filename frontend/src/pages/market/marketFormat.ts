import type { MarketSeries } from '../../api/market'

export const priceColumns = ['min_price', 'modal_price', 'max_price'] as const
export const priceLabels = ['minimum', 'modal', 'maximum'] as const
export const dayMs = 86_400_000

export function marketDate(date: string, locale: string, short = false) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC', day: 'numeric', month: 'short', ...(!short && { year: 'numeric' }),
  }).format(new Date(date))
}

export function marketTime(timestamp: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  }).format(new Date(timestamp))
}

export function marketNumber(value: number, locale: string) {
  return new Intl.NumberFormat(locale).format(value)
}

export function marketDecimal(value: string, locale: string) {
  const [whole, decimal] = value.split('.')
  if (!/^\d+$/.test(whole) || (decimal !== undefined && !/^\d+$/.test(decimal))) return value
  const separator = new Intl.NumberFormat(locale).formatToParts(1.2).find((part) => part.type === 'decimal')?.value ?? '.'
  const grouped = new Intl.NumberFormat(locale).format(BigInt(whole))
  return decimal ? grouped + separator + decimal : grouped
}

export function marketSeriesLabel(series: MarketSeries, missing: string) {
  return [series.commodity, series.market, series.district, series.state, series.variety ?? missing, series.grade ?? missing].join(' · ')
}
