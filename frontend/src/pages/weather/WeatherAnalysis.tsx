import { useLocale } from '../../i18n/useLocale'
import { lazy, Suspense, useState } from 'react'
import type { DailyConditions, HourlyConditions, WeatherForecast } from '../../api/weather'
import { Icon } from '../../components/Icon'
import type { IconName } from '../../components/Icon'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import type { ChartSeries } from './ForecastChart'
import { completeTotal, forecastTimes, formatMetric, formatWindFrom, weatherNumber } from './weatherFormatting'

const LazyForecastChart = lazy(() => import('./ForecastChart').then(({ ForecastChart }) => ({ default: ForecastChart })))

function ForecastChart(props: ChartSeries) {
  return <Suspense fallback={<Skeleton className="weather-chart mt-3 w-full" />}>
    <LazyForecastChart {...props} />
  </Suspense>
}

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

export function WeatherSectionHeading({ id, icon, children, as: Heading = 'h2' }: {
  id: string; icon: IconName; children: string; as?: 'h2' | 'h3'
}) {
  return <Heading id={id} tabIndex={-1} className="flex items-center gap-2.5 text-lg font-bold wrap-anywhere sm:text-xl">
    <span data-domain="weather" className="domain-mark grid size-8 shrink-0 place-items-center rounded-control">
      <Icon name={icon} className="size-4.5" />
    </span>
    <span className="min-w-0">{children}</span>
  </Heading>
}

const hourlyViews = {
  'temperature_c': { label: 'temperature', unit: '°C', comparisonLabel: 'feels_like' },
  'precipitation_mm': { label: 'hourly_precipitation', unit: 'mm', kind: 'bar' },
  'precipitation_probability_percent': { label: 'precipitation_chance', unit: '%' },
  'relative_humidity_percent': { label: 'relative_humidity', unit: '%' },
  'wind_speed_kmh': { label: 'sustained_wind', unit: 'km/h' },
} as const satisfies Record<string, Omit<ChartSeries, 'points'>>

type HourlyView = keyof typeof hourlyViews
export type ForecastWindow = 24 | 48

export function HourlyForecast({ hours, times, window, onWindow }: {
  hours: HourlyConditions[]; times: Times; window: ForecastWindow; onWindow: (window: ForecastWindow) => void
}) {
  const { t } = useLocale('weather')
  const [view, setView] = useState<HourlyView>('temperature_c')
  const points = hourlyPoints(hours, times, view, view === 'temperature_c' ? 'apparent_temperature_c' : undefined)
  return (
    <section aria-labelledby="hourly-weather-title">
      <Card header={<WeatherSectionHeading id="hourly-weather-title" icon="clock">{t('hourly_forecast')}</WeatherSectionHeading>}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 sm:w-60">
            <Select label={t('forecast_variable')} value={view} onChange={(event) => setView(event.target.value as HourlyView)}
              options={Object.entries(hourlyViews).map(([value, { label }]) => ({ value, label: t(label) }))} />
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label={t('hourly_forecast_range')}>
            {([24, 48] as const).map((range) => <Button key={range} size="sm" className="min-h-11"
              variant={range === window ? 'primary' : 'outline'} aria-pressed={range === window} onClick={() => onWindow(range)}>
              {weatherNumber(range)} {t('hours')}
            </Button>)}
          </div>
        </div>
        <ForecastChart points={points} {...hourlyViews[view]} label={t(hourlyViews[view].label)}
          comparisonLabel={view === 'temperature_c' ? t('feels_like') : undefined} />
      </Card>
    </section>
  )
}

function Rainfall({ daily, hours, times }: { daily: DailyConditions[]; hours: HourlyConditions[]; times: Times }) {
  const { t } = useLocale('weather')
  const [view, setView] = useState('daily')
  const total = completeTotal(daily.map((day) => day.precipitation_total_mm))
  const probability = view === 'chance'
  const points = view === 'daily' ? dailyPoints(daily, times, 'precipitation_total_mm')
    : hourlyPoints(hours, times, probability ? 'precipitation_probability_percent' : 'precipitation_mm')
  return (
    <section aria-labelledby="rainfall-title">
      <Card header={<WeatherSectionHeading as="h3" id="rainfall-title" icon="rain">{t('rainfall_analysis')}</WeatherSectionHeading>}>
        <div className="weather-analysis-intro">
          <div>
            <p className="text-xs font-semibold text-muted">{t('seven_day_forecast_precipitation')}</p>
            <p className="font-heading text-2xl font-bold tabular-nums">{formatMetric(total, 'mm')}</p>
            <p className="text-xs text-muted">{total === null ? t('rain_total_missing') : total === 0 ? t('zero_rain_total') : t('rain_total_period')}</p>
          </div>
          <Select label={t('rainfall_view')} value={view} onChange={(event) => setView(event.target.value)}
            options={[{ value: 'daily', label: t('daily_totals') }, { value: 'hourly', label: t('hourly_amounts') }, { value: 'chance', label: t('hourly_chance') }]} />
        </div>
        <ForecastChart points={points} label={t(probability ? 'precipitation_chance' : view === 'daily' ? 'daily_precipitation' : 'hourly_precipitation')}
          unit={probability ? '%' : 'mm'} kind={probability ? undefined : 'bar'} />
      </Card>
    </section>
  )
}

function Wind({ current, hours, times }: { current: WeatherForecast['current']; hours: HourlyConditions[]; times: Times }) {
  const { t } = useLocale('weather')
  const degrees = current.wind_direction_degrees
  return (
    <section aria-labelledby="wind-title">
      <Card header={<WeatherSectionHeading as="h3" id="wind-title" icon="wind">{t('wind_analysis')}</WeatherSectionHeading>}>
        <div className="flex min-h-20 flex-wrap items-center gap-x-5 gap-y-2">
          <div className="weather-compass" aria-hidden="true">
            <span>{t('n')}</span><span>{t('e')}</span><span>{t('s')}</span><span>{t('w')}</span>
            {degrees !== null && <div className="weather-compass-needle" style={{ transform: 'rotate(' + degrees + 'deg)' }} />}
          </div>
          <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-1 text-sm">
            <div><dt className="text-muted">{t('sustained_now')}</dt><dd className="font-semibold">{formatMetric(current.wind_speed_kmh, 'km/h')}</dd></div>
            <div><dt className="text-muted">{t('current_gusts')}</dt><dd className="font-semibold">{formatMetric(current.wind_gusts_kmh, 'km/h')}</dd></div>
            <div className="col-span-2"><dt className="inline text-muted">{t('wind_from')} </dt><dd className="inline font-semibold">{formatWindFrom(degrees)}</dd></div>
          </dl>
        </div>
        <ForecastChart points={hourlyPoints(hours, times, 'wind_speed_kmh', 'wind_gusts_kmh')}
          label={t('sustained_wind')} comparisonLabel={t('gusts')} unit="km/h" />
      </Card>
    </section>
  )
}

const soilViews = {
  soil_moisture_0_to_1cm_m3_m3: { label: 'soil_moisture_depth', unit: 'm³/m³' },
  soil_temperature_0cm_c: { label: 'soil_temperature_depth', unit: '°C' },
} as const
type SoilView = keyof typeof soilViews

function Soil({ hours, times }: { hours: HourlyConditions[]; times: Times }) {
  const { t } = useLocale('weather')
  const [view, setView] = useState<SoilView>('soil_moisture_0_to_1cm_m3_m3')
  const { label, unit } = soilViews[view]
  return (
    <section aria-labelledby="soil-title">
      <Card header={<WeatherSectionHeading as="h3" id="soil-title" icon="crop">{t('soil_conditions')}</WeatherSectionHeading>}>
        <div className="weather-analysis-intro">
          <div>
            <p className="text-xs font-semibold text-muted">{t('current_hour_estimate')}</p>
            <p className="font-heading text-2xl font-bold tabular-nums">{formatMetric(hours[0][view], unit)}</p>
            <p className="text-xs text-muted"><time dateTime={hours[0].time}>{times.instant(hours[0].time)}</time></p>
          </div>
          <Select label={t('soil_variable_and_depth')} value={view} onChange={(event) => setView(event.target.value as SoilView)}
            options={Object.entries(soilViews).map(([value, option]) => ({ value, label: t(option.label) }))} />
        </div>
        <p className="mt-2 text-xs text-muted">{t('weather_model_estimates_for_the_forecast_grid_farm')}</p>
        <ForecastChart points={hourlyPoints(hours, times, view)} label={t(label)} unit={unit} />
      </Card>
    </section>
  )
}

function Evapotranspiration({ daily, hours, times }: { daily: DailyConditions[]; hours: HourlyConditions[]; times: Times }) {
  const { t } = useLocale('weather')
  const [view, setView] = useState('daily')
  const dailyView = view === 'daily'
  return (
    <section aria-labelledby="et-title">
      <Card header={<WeatherSectionHeading as="h3" id="et-title" icon="sun">{t('reference_evapotranspiration')}</WeatherSectionHeading>}>
        <div className="weather-analysis-intro">
          <p className="text-sm text-muted">{t('et0_estimates_how_much_water_the_atmosphere_draws')}</p>
          <Select label={t('et0_period')} value={view} onChange={(event) => setView(event.target.value)}
            options={[{ value: 'daily', label: t('daily_totals_seven') }, { value: 'hourly', label: t('hourly_estimates') }]} />
        </div>
        <ForecastChart points={dailyView ? dailyPoints(daily, times, 'reference_et0_mm') : hourlyPoints(hours, times, 'reference_et0_mm')}
          label={dailyView ? t('daily_et') : t('hourly_et')} unit="mm" kind="bar" />
      </Card>
    </section>
  )
}

export function WeatherAnalysis({ data, times, hours }: { data: WeatherForecast; times: Times; hours: HourlyConditions[] }) {
  const { t } = useLocale('weather')
  return <section aria-labelledby="weather-measurements" className="grid min-w-0 gap-3">
    <h2 id="weather-measurements" tabIndex={-1} className="text-xl font-bold wrap-anywhere">{t('forecast_measurements')}</h2>
    <div className="weather-analysis-grid grid gap-4">
      <Rainfall daily={data.daily} hours={hours} times={times} />
      <Wind current={data.current} hours={hours} times={times} />
      <Soil hours={hours} times={times} />
      <Evapotranspiration daily={data.daily} hours={hours} times={times} />
    </div>
  </section>
}
