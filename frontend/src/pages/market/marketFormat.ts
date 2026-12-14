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
  const sign = value.startsWith('-') ? '-' : ''
  const [whole, decimal] = (sign ? value.slice(1) : value).split('.')
  if (!/^\d+$/.test(whole) || (decimal !== undefined && !/^\d+$/.test(decimal))) return value
  const separator = new Intl.NumberFormat(locale).formatToParts(1.2).find((part) => part.type === 'decimal')?.value ?? '.'
  const grouped = new Intl.NumberFormat(locale).format(BigInt(whole))
  return sign + (decimal ? grouped + separator + decimal : grouped)
}

export function marketSeriesLabel(series: MarketSeries, missing: string) {
  const name = (label: string) => label === label.toLowerCase() ? label.replace(/(^|[\s(/-])([a-z])/g,
    (_, prefix: string, initial: string) => prefix + initial.toUpperCase()) : label
  const place = [series.market, series.district, series.state].map(name)
    .filter((part, index, labels) => labels.indexOf(part) === index).join(', ')
  const grade = series.grade?.toLowerCase() === 'faq' ? 'FAQ' : name(series.grade ?? missing)
  return [name(series.commodity), place, name(series.variety ?? missing), grade].join(' · ')
}
