import { MemoryRouter } from 'react-router'
import { AuthContext } from '../src/auth/useAuth'
// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { i18n } from '../src/i18n'
import { buildMarketInsights } from '../src/pages/market/insightRules'
import type { InsightInputs } from '../src/pages/market/insightRules'
import { MarketInsights } from '../src/pages/market/MarketInsights'
import '../src/pages/market/marketLocale'
import { compatibleFixture, dailyMarketFixture, historyMarketFixture, marketFixture } from './fixtures/market'
import { approvedStatus, blockedStatus, forecastFixture, seasonFixture, testNotice } from './fixtures/marketAdvanced'

const params = new URLSearchParams({ start_date: '2026-12-01', end_date: '2026-12-13', limit: '100', offset: '0' })
const history = historyMarketFixture(params)
const daily = dailyMarketFixture(new URLSearchParams({ limit: '12', offset: '0' }), 'stale_fallback')
const common = { horizon: 3, research: true } satisfies InsightInputs

beforeEach(async () => { await i18n.changeLanguage('en') })

test('describes daily coverage and an unverified report without comparing prices', () => {
  const [coverage, selected] = buildMarketInsights({ ...common, daily,
    selected: { row: daily.records[0], freshness: daily.freshness, source: daily.source } })
  expect(coverage.summary).toMatchObject({ key: 'insight_daily_summary', params: {
    marketCount: { value: 2 }, commodityCount: { value: 2 },
  } })
  expect(coverage.limitations).toContainEqual({ key: 'stale_explanation' })
  expect(coverage.period).toEqual({ start: '2026-12-12', end: '2026-12-13' })
  expect(selected.id).toBe('selected-report')
  expect(selected.unit?.verified).toBe(false)
  expect(selected.limitations).toContainEqual({ key: 'insight_single_report' })
  expect(selected.sources).toEqual([daily.source])
})

test('uses actual bounded dates and modal movement only for a compatible historical page', () => {
  const increased = { ...history, records: history.records.map((row, i) => ({ ...row, modal_price: i ? '2180.58' : '2180.50' })) }
  const events = buildMarketInsights({ ...common, history: increased, historySeries: compatibleFixture })
  expect(events.map(({ id }) => id)).toEqual(['historical-reporting', 'historical-movement'])
  expect(events[1].summary).toEqual({ key: 'insight_modal_rise', params: { difference: { type: 'amount', value: '0.08' } } })
  expect(events[1].period).toEqual({ start: '2026-12-01', end: '2026-12-04' })
  expect(events[0].period).toEqual({ start: '2026-12-01', end: '2026-12-13' })
  expect(buildMarketInsights({ ...common, history, historySeries: marketFixture })).toEqual([])
  expect(buildMarketInsights({ ...common, history, historySeries: compatibleFixture, research: false })).toEqual([])
  const unknownPriceHistory = { ...history, series: { ...history.series, series: marketFixture } }
  expect(buildMarketInsights({ ...common, history: unknownPriceHistory, historySeries: marketFixture }).map(({ id }) => id))
    .toEqual(['historical-reporting'])
  const single = { ...history, records: history.records.slice(0, 1) }
  expect(buildMarketInsights({ ...common, history: single, historySeries: compatibleFixture }).map(({ id }) => id))
    .toEqual(['historical-reporting'])
})

test('preserves matched years, blocks restricted history, and scopes forecast eligibility to the exact horizon', () => {
  const choices = { ...common, seasonal: seasonFixture, historySeries: compatibleFixture,
    registry: approvedStatus, forecastSeries: compatibleFixture, prediction: forecastFixture }
  const [season, forecast] = buildMarketInsights(choices)
  expect(season.summary.params).toMatchObject({ months: { value: [7, 8, 9, 10] }, years: { value: 2 } })
  expect(season.limitations).toContainEqual({ key: 'insight_season_no_recurrence' })
  expect(forecast.summary.key).toBe('insight_forecast_eligible')
  expect(buildMarketInsights({ ...choices, research: false, horizon: 7 }).map((entry) => entry.summary.key))
    .toEqual(['insight_forecast_blocked'])
  expect(buildMarketInsights({ ...choices, forecastSeries: marketFixture, research: false })[0].summary.key)
    .toBe('insight_forecast_blocked')
  const failedReply = { ...common, registry: approvedStatus, forecastSeries: compatibleFixture,
    prediction: { status: 'unavailable' as const, horizon_days: 3 as const, series_id: compatibleFixture.series_id,
      reasons: [testNotice('stale_observations', 'Age evidence is insufficient.')] } }
  expect(buildMarketInsights(failedReply)[0].summary.key).toBe('insight_forecast_blocked')
})

test('localizes evidence and keeps an expanded manual break-even insight open until the result is cleared', async () => {
  const user = userEvent.setup()
  const data = { ...common, registry: blockedStatus, breakEven: { price: '2189.47', remaining: '9.5', days: 3 } }
  const { rerender } = render(<MemoryRouter><AuthContext.Provider value={{ status: "unconfigured" }}><MarketInsights evidence={data} /></AuthContext.Provider></MemoryRouter>)
  const region = screen.getByRole('region', { name: 'Market Insights' })
  const result = within(region).getByText(/submitted assumptions imply/)
  await user.click(result)
  expect(region.querySelector('details')).toHaveAttribute('open')
  expect(within(region).getByText('Remaining saleable quantity (quintals)')).toBeVisible()
  await act(async () => { await i18n.changeLanguage('hi') })
  const translated = screen.getByRole('region', { name: 'मंडी साक्ष्य और निष्कर्ष' })
  expect(translated.querySelector('details')).toHaveAttribute('open')
  expect(within(translated).getByText(/2,189.47/)).toBeVisible()
  rerender(<MemoryRouter><AuthContext.Provider value={{ status: "unconfigured" }}><MarketInsights evidence={common} /></AuthContext.Provider></MemoryRouter>)
  expect(translated.querySelector('details')).not.toBeInTheDocument()
  expect(translated).toHaveTextContent(/मंडी साक्ष्य उपलब्ध नहीं हैं/)
})

test('renders singular coverage for one market and one commodity', () => {
  const single = { ...daily, records: daily.records.slice(0, 1) }
  render(<MemoryRouter><AuthContext.Provider value={{ status: 'unconfigured' }}>
    <MarketInsights evidence={{ ...common, daily: single }} />
  </AuthContext.Provider></MemoryRouter>)
  expect(screen.getByText('This provider page contains reports from 1 market across 1 commodity.')).toBeVisible()
})
