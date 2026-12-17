import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MarketHistory, MarketPrice } from '../../api/market'
import { useLocale } from '../../i18n/useLocale'
import { MarketUnit, PriceValue } from './MarketParts'
import { dayMs, marketDate, marketNumber, priceColumns, priceLabels } from './marketFormat'

const colors = ['var(--fc-info-ink)', 'var(--fc-primary)', 'var(--fc-warning-ink)']
const dashes = ['4 4', undefined, '7 3']
type Point = { time: number; report: MarketPrice | null } & Record<typeof priceColumns[number], number | null>

function chartPoints(records: MarketPrice[]): Point[] {
  const points: Point[] = []
  for (const [index, row] of records.entries()) {
    const time = Date.parse(row.observation_date)
    const previous = records[index - 1]
    if (previous && time - Date.parse(previous.observation_date) > dayMs) {
      points.push({ time: Date.parse(previous.observation_date) + dayMs, report: null,
        min_price: null, modal_price: null, max_price: null })
    }
    points.push({ time, report: row, min_price: row.min_price === null ? null : Number(row.min_price),
      modal_price: Number(row.modal_price), max_price: row.max_price === null ? null : Number(row.max_price) })
  }
  return points
}

export default function MarketChart({ history }: { history: MarketHistory }) {
  const { t, locale } = useLocale('market')
  const points = chartPoints(history.records)
  const columns = priceColumns.flatMap((column, index) =>
    history.records.some((row) => row[column] !== null) ? [{ column, index }] : [])
  const domain = [Date.parse(history.window.start_date), Date.parse(history.window.end_date)] as const
  const first = history.records[0]
  const last = history.records.at(-1)
  return <figure aria-labelledby="market-chart-title" className="min-w-0">
    <figcaption className="grid gap-2 pb-3">
      <h3 id="market-chart-title" className="font-bold">{t('chart_title')}</h3>
      <p className="text-sm text-muted">{t('chart_page')}</p>
      {first && last && <p className="text-sm font-semibold">{t('chart_observations', {
        first: marketDate(first.observation_date, locale), last: marketDate(last.observation_date, locale),
        total: marketNumber(history.records.length, locale),
      })}</p>}
      <div className="flex flex-wrap items-start gap-3">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
          {columns.map(({ column, index }) => <li className="flex items-center gap-2" key={column}>
            <svg aria-hidden="true" width="20" height="8">
              <line x1="0" y1="4" x2="20" y2="4" stroke={colors[index]} strokeWidth="2" strokeDasharray={dashes[index]} />
            </svg>{t(priceLabels[index])}
          </li>)}
        </ul>
        <MarketUnit series={history.series.series} />
      </div>
    </figcaption>
    <div className="market-chart">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart data={points} accessibilityLayer aria-label={t('chart_accessible')}
          margin={{ top: 8, right: 16, bottom: 6, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--fc-line)" />
          <XAxis type="number" dataKey="time" domain={domain[0] === domain[1] ? [domain[0] - dayMs, domain[1] + dayMs] : domain}
            scale="time" tickCount={6} minTickGap={20} tickLine={false} axisLine={{ stroke: 'var(--fc-line)' }}
            tick={{ fill: 'var(--fc-muted)', fontSize: 11 }}
            tickFormatter={(value: number) => marketDate(new Date(value).toISOString(), locale, true)} />
          <YAxis domain={['auto', 'auto']} tickCount={4} width={57} tickLine={false}
            axisLine={{ stroke: 'var(--fc-line)' }} tick={{ fill: 'var(--fc-muted)', fontSize: 11 }}
            tickFormatter={(value: number) => marketNumber(value, locale)} />
          <Tooltip isAnimationActive={false} cursor={{ stroke: 'var(--fc-control)', strokeDasharray: '4 3' }}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as Point | undefined
              if (!active || !point?.report) return null
              const report = point.report
              return <div className="rounded-control border border-control bg-surface p-2 text-xs text-ink shadow-panel" role="status">
                <p className="mb-1 font-semibold">{marketDate(report.observation_date, locale)}</p>
                {columns.map(({ column, index }) =>
                  <p key={column}>{t(priceLabels[index])} · <PriceValue value={report[column]} /></p>)}
              </div>
            }} />
          {columns.map(({ column, index }) => <Line key={column} name={t(priceLabels[index])} dataKey={column}
            type="linear" stroke={colors[index]} strokeWidth={index === 1 ? 2.5 : 1.6} strokeDasharray={dashes[index]}
            connectNulls={false} dot={{ r: 2, strokeWidth: 0, fill: colors[index] }} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  </figure>
}
