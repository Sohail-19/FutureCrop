import type { MarketPrice, MarketSeries } from '../../api/market'

export const massUnits = ['kg', 'quintal', 'tonne'] as const
export type MassUnit = typeof massUnits[number]
const kilograms: Record<MassUnit, bigint> = { kg: 1n, quintal: 100n, tonne: 1000n }

export const expenseFields = ['seed', 'fertilizer', 'pesticide', 'irrigation', 'labour', 'machinery',
  'transport', 'storage', 'other'] as const

export type Quote = {
  source: 'official' | 'history' | 'forecast'
  amount: string
  unit: MassUnit | null
  date: string
  series: MarketSeries
}

export function observedQuote(source: 'official' | 'history', price: MarketPrice, series: MarketSeries): Quote {
  return {
    source, amount: price.modal_price, date: price.observation_date,
    series,
    unit: series.currency === 'INR' && series.price_unit_verified
      ? massUnits.find((unit) => unit === series.price_unit) ?? null : null,
  }
}

export function sameQuote(first: Quote, second: Quote) {
  return first.source === second.source && first.series.series_id === second.series.series_id &&
    first.unit === second.unit && first.date === second.date && first.amount === second.amount
}

export function parseFixed(raw: string, precision: number, limit = 1_000_000_000n): bigint | null {
  const digits = raw.trim().replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
  if (!/^\d{1,10}(?:\.\d+)?$/.test(digits)) return null
  const [whole, fraction = ''] = digits.split('.')
  const exactFraction = fraction.replace(/0+$/, '')
  if (exactFraction.length > precision) return null
  const scale = 10n ** BigInt(precision)
  const value = BigInt(whole) * scale + BigInt(exactFraction.padEnd(precision, '0') || '0')
  return value <= limit * scale ? value : null
}

export function fixedText(value: bigint, precision = 2) {
  const sign = value < 0n ? '-' : ''
  const digits = (value < 0n ? -value : value).toString().padStart(precision + 1, '0')
  return sign + (precision === 0 ? digits : digits.slice(0, -precision) + '.' + digits.slice(-precision))
}

function rounded(numerator: bigint, denominator: bigint) {
  const sign = numerator < 0n ? -1n : 1n
  const magnitude = numerator * sign
  return sign * ((2n * magnitude + denominator) / (2n * denominator))
}

export function profitEstimate(quantity: bigint, quantityUnit: MassUnit, price: bigint, priceUnit: MassUnit,
  expenses: (bigint | null)[]) {
  // Quantity is in thousandths and price is in millionths of an INR. Expenses are in paise.
  const mass = quantity * kilograms[quantityUnit]
  const priceUnitScale = kilograms[priceUnit]
  const revenueNumerator = mass * price
  const paiseDenominator = 10_000_000n * priceUnitScale
  const expensePaise = expenses.reduce<bigint>((total, expense) => total + (expense ?? 0n), 0n)
  const cost = expensePaise * paiseDenominator
  const net = revenueNumerator - cost
  return {
    revenue: rounded(revenueNumerator, paiseDenominator), expenses: expensePaise,
    net: rounded(net, paiseDenominator), incomplete: expenses.some((expense) => expense === null),
    margin: revenueNumerator > 0n ? rounded(net * 10_000n, revenueNumerator) : null,
    returnOnCost: cost > 0n ? rounded(net * 10_000n, cost) : null,
    breakEven: mass > 0n ? rounded(expensePaise * 1000n * priceUnitScale, mass) : null,
  }
}
