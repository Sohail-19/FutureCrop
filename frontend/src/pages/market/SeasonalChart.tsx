import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { SeasonalMonth } from '../../api/marketAdvanced'
import { useLocale } from '../../i18n/useLocale'
import { marketNumber } from './marketFormat'

export default function SeasonalChart({ points, label }: { points: SeasonalMonth[]; label: string }) {
  const { t, locale } = useLocale('market')
  const byMonth = new Map(points.map((point) => [point.month, Number(point.median)]))
  const months = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' })
  const data = Array.from({ length: 12 }, (_, index) => ({
    label: months.format(new Date(Date.UTC(2024, index, 1))), median: byMonth.get(index + 1) ?? null,
  }))
  return <figure aria-label={label}>
    <figcaption className="mb-2 text-sm font-semibold">{label}</figcaption>
    <div className="market-chart">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart accessibilityLayer aria-label={label} data={data} margin={{ top: 8, right: 6, bottom: 6, left: 0 }}>
          <CartesianGrid stroke="var(--fc-line)" vertical={false} />
          <XAxis dataKey="label" minTickGap={12} tick={{ fill: 'var(--fc-muted)', fontSize: 11 }} />
          <YAxis width={58} tick={{ fill: 'var(--fc-muted)', fontSize: 11 }} tickFormatter={(value: number) => marketNumber(value, locale)} />
          <Tooltip isAnimationActive={false} contentStyle={{ background: 'var(--fc-surface)', color: 'var(--fc-ink)' }}
            formatter={(value) => [value == null ? t('not_reported') : marketNumber(Number(value), locale), t('season_median')]} />
          <Bar dataKey="median" name={t('season_median')} fill="var(--fc-primary)" maxBarSize={44} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  </figure>
}
