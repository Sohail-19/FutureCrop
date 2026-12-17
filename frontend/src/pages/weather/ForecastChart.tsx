import { useLocale } from '../../i18n/useLocale'
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatMetric, weatherNumber } from './weatherFormatting'
import type { WeatherUnit } from './weatherFormatting'

type ChartPoint = { tick: string; label: string; value: number | null; comparison?: number | null }

export type ChartSeries = {
  points: ChartPoint[]
  label: string
  comparisonLabel?: string
  unit: WeatherUnit
  kind?: 'bar'
}

const colors = ['var(--weather-series)', 'var(--weather-comparison)']
const dash = '6 4'

export function ForecastChart({ points, label, comparisonLabel, unit, kind }: ChartSeries) {
  const { t } = useLocale('weather')
  const available = points.some(({ value, comparison }) => value !== null || comparison != null)
  const readings = points.flatMap(({ value }) => value === null ? [] : [value])
  const minimum = readings.length ? formatMetric(Math.min(...readings), unit) : undefined
  const maximum = readings.length ? formatMetric(Math.max(...readings), unit) : undefined
  const data = points.map((point, index) => ({ ...point, index }))
  const unitDomain = unit === '%' ? [0, 100] as const : unit === '°C' ? ['auto', 'auto'] as const : [0, 'auto'] as const

  return (
    <figure aria-label={t('chart_label', { label })} className="mt-3 min-w-0">
      <figcaption className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-ink">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="w-4 border-t-2" style={{ borderColor: colors[0] }} />
          {label} ({unit})
        </span>
        {comparisonLabel && <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="w-4 border-t-2 border-dashed" style={{ borderColor: colors[1] }} />
          {comparisonLabel} ({unit})
        </span>}
      </figcaption>
      {minimum && maximum && <p className="mb-2 flex flex-wrap gap-x-2 text-sm text-muted">
        <span className="font-semibold text-ink tabular-nums">{minimum === maximum ? minimum : t('forecast_value_range', { minimum, maximum })}</span>
        {readings.length < points.length && <span>{t('forecast_readings_available', {
          complete: weatherNumber(readings.length), total: weatherNumber(points.length),
        })}</span>}
      </p>}
      {available ? (
        <div className="weather-chart min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <ComposedChart data={data} accessibilityLayer aria-label={t('chart_accessible', { label })}
              margin={{ top: 10, right: 13, bottom: 1, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--fc-line)" />
              <XAxis dataKey="index" tickFormatter={(index: number) => points[index]?.tick ?? ''} minTickGap={22}
                tick={{ fill: 'var(--fc-muted)', fontSize: 11 }} axisLine={{ stroke: 'var(--fc-line)' }} tickLine={false} />
              <YAxis domain={unitDomain} tickCount={4} width={44} tickFormatter={(value: number) => weatherNumber(value, true)}
                tick={{ fill: 'var(--fc-muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip filterNull={false} isAnimationActive={false} cursor={{ stroke: 'var(--fc-control)', strokeDasharray: '4 3' }}
                content={({ active, label: index }) => {
                  const point = index === undefined ? undefined : points[Number(index)]
                  if (!active || !point) return null
                  return <div className="weather-chart-tooltip rounded-control border border-control bg-surface p-2 text-xs text-ink shadow-panel" role="status">
                    <p className="mb-1 font-semibold">{point.label}</p>
                    <p>{label} · {formatMetric(point.value, unit)}</p>
                    {comparisonLabel && <p>{comparisonLabel} · {formatMetric(point.comparison ?? null, unit)}</p>}
                  </div>
                }} />
              {kind === 'bar' ? (
                <Bar name={label} dataKey="value" fill={colors[0]} radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false} />
              ) : (
                <Line name={label} dataKey="value" stroke={colors[0]} strokeWidth={2.5} connectNulls={false}
                  dot={{ r: 2, strokeWidth: 0, fill: colors[0] }} isAnimationActive={false} />
              )}
              {comparisonLabel && <Line name={comparisonLabel} dataKey="comparison" stroke={colors[1]} strokeWidth={2.5}
                strokeDasharray={dash} connectNulls={false} dot={{ r: 2, strokeWidth: 0, fill: colors[1] }} isAnimationActive={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : <p className="rounded-control border border-line bg-elevated p-4 text-sm text-muted">{t('no_data_available_for_this_period')}</p>}
      <details className="mt-2 min-w-0 border-t border-line">
        <summary className="min-h-11 w-fit cursor-pointer rounded-control py-3 text-sm font-semibold text-action-ink wrap-anywhere">{t('chart_table', { label: label.toLowerCase() })}</summary>
        <table className="w-full table-fixed border-collapse text-start text-xs wrap-anywhere sm:text-sm">
          <caption className="sr-only">{t('chart_caption', { label })}</caption>
          <thead className="text-muted">
            <tr className="border-b border-line">
              <th scope="col" className="w-[42%] py-2 text-start">{t('local_time')}</th>
              <th scope="col" className="py-2 ps-2 text-start">{label}</th>
              {comparisonLabel && <th scope="col" className="py-2 ps-2 text-start">{comparisonLabel}</th>}
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => (
              <tr key={index} className="border-b border-line last:border-b-0">
                <th scope="row" className="py-2 text-start font-medium">{point.label}</th>
                <td className="py-2 ps-2">{formatMetric(point.value, unit)}</td>
                {comparisonLabel && <td className="py-2 ps-2">{formatMetric(point.comparison ?? null, unit)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
