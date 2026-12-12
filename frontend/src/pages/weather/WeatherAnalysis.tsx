import { useState } from 'react'
import type { DailyConditions, HourlyConditions, WeatherForecast } from '../../api/weather'
import { Icon } from '../../components/Icon'
import type { IconName } from '../../components/Icon'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { ForecastChart } from './ForecastChart'
import type { ChartSeries } from './ForecastChart'
import { completeTotal, forecastTimes, formatMetric, formatWindFrom } from './weatherFormatting'

type Times = ReturnType<typeof forecastTimes>
type HourMetric = Exclude<keyof HourlyConditions, 'time'>
type DayMetric = Exclude<keyof DailyConditions, 'date' | 'sunrise' | 'sunset'>

function hourlyPoints(hours: HourlyConditions[], times: Times, metric: HourMetric, comparison?: HourMetric) {
  return hours.map((hour) => ({
    tick: times.hour(hour.time), label: times.instant(hour.time), value: hour[metric] ?? null,
    comparison: comparison ? hour[comparison] ?? null : undefined,
  }))
}

function dailyPoints(days: DailyConditions[], times: Times, metric: DayMetric) {
  return days.map((day) => ({ tick: times.shortDay(day.date), label: times.day(day.date), value: day[metric] }))
}

export function WeatherSectionHeading({ id, icon, children }: { id: string; icon: IconName; children: string }) {
  return <h2 id={id} className="flex items-center gap-2.5 text-lg font-bold sm:text-xl">
    <span data-domain="weather" className="domain-mark grid size-8 shrink-0 place-items-center rounded-control">
      <Icon name={icon} className="size-4.5" />
    </span>
    {children}
  </h2>
}

const hourlyViews = {
  'temperature_c': { label: 'Temperature', unit: '°C', comparisonLabel: 'Feels like' },
  'precipitation_mm': { label: 'Hourly precipitation', unit: 'mm', kind: 'bar' },
  'precipitation_probability_percent': { label: 'Precipitation chance', unit: '%' },
  'relative_humidity_percent': { label: 'Relative humidity', unit: '%' },
  'wind_speed_kmh': { label: 'Sustained wind', unit: 'km/h' },
} as const satisfies Record<string, Omit<ChartSeries, 'points'>>

type HourlyView = keyof typeof hourlyViews
type ForecastWindow = 24 | 48

function HourlyForecast({ hours, times, window, onWindow }: {
  hours: HourlyConditions[]; times: Times; window: ForecastWindow; onWindow: (window: ForecastWindow) => void
}) {
  const [view, setView] = useState<HourlyView>('temperature_c')
  const points = hourlyPoints(hours, times, view, view === 'temperature_c' ? 'apparent_temperature_c' : undefined)
  return (
    <section aria-labelledby="hourly-weather-title">
      <Card header={<WeatherSectionHeading id="hourly-weather-title" icon="clock">Hourly forecast</WeatherSectionHeading>}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 sm:w-60">
            <Select label="Forecast variable" value={view} onChange={(event) => setView(event.target.value as HourlyView)}
              options={Object.entries(hourlyViews).map(([value, { label }]) => ({ value, label }))} />
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Hourly forecast range">
            {([24, 48] as const).map((range) => <Button key={range} size="sm"
              variant={range === window ? 'primary' : 'outline'} aria-pressed={range === window} onClick={() => onWindow(range)}>
              {range} hours
            </Button>)}
          </div>
        </div>
        <ForecastChart points={points} {...hourlyViews[view]} />
      </Card>
    </section>
  )
}

function Rainfall({ daily, hours, times }: { daily: DailyConditions[]; hours: HourlyConditions[]; times: Times }) {
  const [view, setView] = useState('daily')
  const total = completeTotal(daily.map((day) => day.precipitation_total_mm))
  const probability = view === 'chance'
  const points = view === 'daily' ? dailyPoints(daily, times, 'precipitation_total_mm')
    : hourlyPoints(hours, times, probability ? 'precipitation_probability_percent' : 'precipitation_mm')
  return (
    <section aria-labelledby="rainfall-title">
      <Card header={<WeatherSectionHeading id="rainfall-title" icon="rain">Rainfall analysis</WeatherSectionHeading>}>
        <div className="weather-analysis-intro">
          <div>
            <p className="text-xs font-semibold text-muted">Seven-day forecast precipitation</p>
            <p className="font-heading text-2xl font-bold tabular-nums">{formatMetric(total, 'mm')}</p>
            <p className="text-xs text-muted">{total === null ? 'A complete total needs all seven daily amounts.' : 'Includes today · all precipitation types'}</p>
          </div>
          <Select label="Rainfall view" value={view} onChange={(event) => setView(event.target.value)}
            options={[{ value: 'daily', label: 'Daily totals' }, { value: 'hourly', label: 'Hourly amounts' }, { value: 'chance', label: 'Hourly chance' }]} />
        </div>
        <ForecastChart points={points} label={probability ? 'Precipitation chance' : view === 'daily' ? 'Daily precipitation' : 'Hourly precipitation'}
          unit={probability ? '%' : 'mm'} kind={probability ? undefined : 'bar'} />
      </Card>
    </section>
  )
}

function Wind({ current, hours, times }: { current: WeatherForecast['current']; hours: HourlyConditions[]; times: Times }) {
  const degrees = current.wind_direction_degrees
  return (
    <section aria-labelledby="wind-title">
      <Card header={<WeatherSectionHeading id="wind-title" icon="wind">Wind analysis</WeatherSectionHeading>}>
        <div className="flex min-h-20 flex-wrap items-center gap-x-5 gap-y-2">
          <div className="weather-compass" aria-hidden="true">
            <span>N</span><span>E</span><span>S</span><span>W</span>
            {degrees !== null && <div className="weather-compass-needle" style={{ transform: 'rotate(' + degrees + 'deg)' }} />}
          </div>
          <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-1 text-sm">
            <div><dt className="text-muted">Sustained now</dt><dd className="font-semibold">{formatMetric(current.wind_speed_kmh, 'km/h')}</dd></div>
            <div><dt className="text-muted">Current gusts</dt><dd className="font-semibold">{formatMetric(current.wind_gusts_kmh, 'km/h')}</dd></div>
            <div className="col-span-2"><dt className="inline text-muted">Wind from </dt><dd className="inline font-semibold">{formatWindFrom(degrees)}</dd></div>
          </dl>
        </div>
        <ForecastChart points={hourlyPoints(hours, times, 'wind_speed_kmh', 'wind_gusts_kmh')}
          label="Sustained wind" comparisonLabel="Gusts" unit="km/h" />
      </Card>
    </section>
  )
}

const soilViews = {
  soil_moisture_0_to_1cm_m3_m3: { label: 'Moisture · 0–1 cm', unit: 'm³/m³' },
  soil_temperature_0cm_c: { label: 'Temperature · 0 cm', unit: '°C' },
} as const
type SoilView = keyof typeof soilViews

function Soil({ hours, times }: { hours: HourlyConditions[]; times: Times }) {
  const [view, setView] = useState<SoilView>('soil_moisture_0_to_1cm_m3_m3')
  const { label, unit } = soilViews[view]
  return (
    <section aria-labelledby="soil-title">
      <Card header={<WeatherSectionHeading id="soil-title" icon="crop">Soil conditions</WeatherSectionHeading>}>
        <div className="weather-analysis-intro">
          <div>
            <p className="text-xs font-semibold text-muted">Current-hour estimate</p>
            <p className="font-heading text-2xl font-bold tabular-nums">{formatMetric(hours[0][view], unit)}</p>
            <p className="text-xs text-muted"><time dateTime={hours[0].time}>{times.instant(hours[0].time)}</time></p>
          </div>
          <Select label="Soil variable and depth" value={view} onChange={(event) => setView(event.target.value as SoilView)}
            options={Object.entries(soilViews).map(([value, option]) => ({ value, label: option.label }))} />
        </div>
        <p className="mt-2 text-xs text-muted">Weather-model estimates for the forecast grid. Farm measurements can differ.</p>
        <ForecastChart points={hourlyPoints(hours, times, view)} label={label} unit={unit} />
      </Card>
    </section>
  )
}

function Evapotranspiration({ daily, hours, times }: { daily: DailyConditions[]; hours: HourlyConditions[]; times: Times }) {
  const [view, setView] = useState('daily')
  const dailyView = view === 'daily'
  return (
    <section aria-labelledby="et-title">
      <Card header={<WeatherSectionHeading id="et-title" icon="sun">Reference evapotranspiration</WeatherSectionHeading>}>
        <div className="weather-analysis-intro">
          <p className="text-sm text-muted">ET₀ estimates how much water the atmosphere draws from well-watered grass. Actual irrigation needs depend on the crop and field.</p>
          <Select label="ET₀ period" value={view} onChange={(event) => setView(event.target.value)}
            options={[{ value: 'daily', label: 'Daily totals (7)' }, { value: 'hourly', label: 'Hourly estimates' }]} />
        </div>
        <ForecastChart points={dailyView ? dailyPoints(daily, times, 'reference_et0_mm') : hourlyPoints(hours, times, 'reference_et0_mm')}
          label={dailyView ? 'Daily ET₀' : 'Hourly ET₀'} unit="mm" kind="bar" />
      </Card>
    </section>
  )
}

export function WeatherAnalysis({ data, times, dailyForecast }: { data: WeatherForecast; times: Times; dailyForecast: React.ReactNode }) {
  const [window, setWindow] = useState<ForecastWindow>(24)
  const hours = data.hourly.slice(0, window)
  return <>
    <HourlyForecast hours={hours} times={times} window={window} onWindow={setWindow} />
    {dailyForecast}
    <div className="weather-analysis-grid grid gap-4">
      <Rainfall daily={data.daily} hours={hours} times={times} />
      <Wind current={data.current} hours={hours} times={times} />
      <Soil hours={hours} times={times} />
      <Evapotranspiration daily={data.daily} hours={hours} times={times} />
    </div>
  </>
}
