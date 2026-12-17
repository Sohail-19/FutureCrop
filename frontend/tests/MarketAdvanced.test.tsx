import { AuthContext } from '../src/auth/useAuth'
// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { calculateMarketDecision, getMarketForecast, getMarketForecastStatus, getMarketSeasonality } from '../src/api/marketAdvanced'
import { LanguageToggle } from '../src/components/ui/LanguageToggle'
import { ThemeToggle } from '../src/components/ui/ThemeToggle'
import { i18n } from '../src/i18n'
import { moduleNavigation } from '../src/navigation/modules'
import { parseFixed, profitEstimate } from '../src/pages/market/marketFinance'
import { MarketPage } from '../src/pages/market/MarketPage'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { deferred, jsonResponse, mockFetch, registryModules } from './fixtures/api'
import { compatibleFixture, fixtureMarketResponse, marketStatusFixture } from './fixtures/market'
import { approvedStatus, blockedStatus, decisionFixture, forecastFixture, seasonFixture, testNotice } from './fixtures/marketAdvanced'

vi.mock('../src/pages/market/MarketChart', () => ({ default: () => <div>Controlled historical chart</div> }))
vi.mock('../src/pages/market/SeasonalChart', () => ({ default: () => <div>Controlled seasonal chart</div> }))

const module = moduleNavigation.find(({ id }) => id === 'market')!
const query = { series_id: compatibleFixture.series_id, horizon_days: 3 } as const
const manual = { quantity_quintals: '10.000', loss_percent: '5.000', storage_inr: '500.000', transport_inr: '200.000',
  handling_inr: '100.000', entered_current_price: { amount: '2000.000', currency: 'INR', price_unit: 'quintal' } } as const

function service(options: { approved?: boolean; pointOnly?: boolean; restricted?: boolean;
  decision?: (request: Request) => Promise<Response> } = {}) {
  return mockFetch(async (request) => {
    const url = new URL(request.url)
    expect(request.credentials).toBe('omit')
    if (url.pathname.endsWith('/forecast/status')) return jsonResponse(options.approved ? approvedStatus : blockedStatus)
    if (url.pathname.endsWith('/forecast')) return jsonResponse(options.pointOnly ? { ...forecastFixture, interval: {
      status: 'unavailable', reasons: [testNotice('interval_not_approved', 'The uncertainty interval has no release approval.')],
    } } : forecastFixture)
    if (url.pathname.endsWith('/seasonality')) return jsonResponse(seasonFixture)
    if (url.pathname.endsWith('/decision')) return options.decision ? options.decision(request) : jsonResponse(decisionFixture(await request.json()))
    if (options.restricted && url.pathname.endsWith('/data/status')) return jsonResponse({
      ...marketStatusFixture, snapshot_state: 'production_blocked', snapshot: null,
    })
    if (url.pathname.endsWith('/market/status')) return jsonResponse(registryModules[2])
    return jsonResponse(fixtureMarketResponse(url))
  })
}
function requested(fetch: ReturnType<typeof mockFetch>, suffix: string) {
  return fetch.mock.calls.map(([request]) => request).filter((request) => new URL(request.url).pathname.endsWith(suffix))
}
function page() {
  return render(<ThemeProvider><ThemeToggle /><LanguageToggle /><MemoryRouter><AuthContext.Provider value={{ status: "unconfigured" }}><MarketPage module={module} /></AuthContext.Provider></MemoryRouter></ThemeProvider>)
}
async function input(region: HTMLElement, user: ReturnType<typeof userEvent.setup>, label: string, value: string) {
  await user.type(within(region).getByRole('textbox', { name: label }), value)
}
async function sellingInputs(region: HTMLElement, user: ReturnType<typeof userEvent.setup>, withPrice = true) {
  if (withPrice) {
    await input(region, user, 'Current selling price (INR per quintal)', '2000')
    await user.click(within(region).getByRole('checkbox', { name: /confirm this price/ }))
  }
  await input(region, user, 'Quantity available for sale (quintals)', '10')
  await input(region, user, 'Waiting storage expenses (INR)', '500')
  await input(region, user, 'Additional transport (INR)', '200')
  await input(region, user, 'Additional handling (INR)', '100')
  await input(region, user, 'Expected quantity loss (%)', '5')
}
beforeEach(async () => { localStorage.clear(); await i18n.changeLanguage('en') })

test('validates all advanced contracts and rejects mismatched series, inverted intervals and unsupported decision outcomes', async () => {
  service({ approved: true })
  await expect(getMarketForecastStatus()).resolves.toMatchObject({ currently_forecastable_models: 1 })
  await expect(getMarketForecast(query)).resolves.toMatchObject({ status: 'available' })
  await expect(getMarketSeasonality(query.series_id)).resolves.toMatchObject({ status: 'descriptive' })
  await expect(calculateMarketDecision(manual)).resolves.toMatchObject({ outcome: 'forecast_unavailable' })
  mockFetch(async () => jsonResponse({ ...forecastFixture, interval: { ...forecastFixture.interval, lower: '2990' } }))
  await expect(getMarketForecast(query)).rejects.toMatchObject({ kind: 'invalid_response' })
  mockFetch(async () => jsonResponse({ ...seasonFixture, series: { ...compatibleFixture, series_id: 'f'.repeat(64) } }))
  await expect(getMarketSeasonality(query.series_id)).rejects.toMatchObject({ kind: 'invalid_response' })
  mockFetch(async () => jsonResponse({ ...decisionFixture(manual), outcome: 'wait_may_be_preferable' }))
  await expect(calculateMarketDecision(manual)).rejects.toMatchObject({ kind: 'invalid_response' })
})

test('checks blocked registry, avoids prediction requests, and renders a controlled seasonality response only after selection', async () => {
  const user = userEvent.setup()
  const fetch = service()
  page()
  const forecast = await screen.findByRole('region', { name: 'Forecasts and uncertainty' })
  expect(await within(forecast).findByText(/no production release approval/)).toBeVisible()
  expect(requested(fetch, '/forecast')).toHaveLength(0)
  const history = screen.getByRole('region', { name: 'Historical price analysis' })
  await user.selectOptions(await within(history).findByRole('combobox', { name: 'Exact market series' }), compatibleFixture.series_id)
  const seasonal = screen.getByRole('region', { name: 'Seasonal price patterns' })
  await user.click(within(seasonal).getByRole('button', { name: 'Load seasonal analysis' }))
  expect(await within(seasonal).findByText(/July, August, September,? and October/)).toBeVisible()
  expect(within(seasonal).getByText(/2023 and 2024/)).toBeVisible()
  expect(within(seasonal).getByText('Future recurrence remains unverified.')).toBeVisible()
  expect(requested(fetch, '/seasonality')).toHaveLength(1)
  expect(requested(fetch, '/forecast')).toHaveLength(0)
})

test.each([true, false])('renders a controlled point forecast and respects range eligibility (%s)', async (pointOnly) => {
  const user = userEvent.setup()
  const fetch = service({ approved: true, pointOnly })
  page()
  const section = await screen.findByRole('region', { name: 'Forecasts and uncertainty' })
  expect(await within(section).findByText('trailing_mean_7', { exact: false })).toBeVisible()
  expect(within(section).getAllByText('2,570.00').length).toBeGreaterThan(0)
  const expected = pointOnly ? 'The uncertainty interval has no release approval.' : 'Lower prediction bound'
  expect(within(section).getByText(expected)).toBeVisible()
  await user.selectOptions(within(section).getByRole('combobox', { name: 'Forecast horizon' }), '7')
  expect(within(section).queryByText('2,570.00')).not.toBeInTheDocument()
  expect(requested(fetch, '/forecast')).toHaveLength(1)
})

test('restricted history makes no seasonal request and does not offer an unknown daily unit to calculators', async () => {
  const fetch = service({ restricted: true })
  const user = userEvent.setup()
  page()
  expect(await screen.findByText(/Seasonal analysis requires access/)).toBeVisible()
  const row = await screen.findByRole('row', { name: /Fixture Potato/ })
  await user.click(within(row).getByRole('button'))
  const profit = screen.getByRole('region', { name: 'Profit and Expense Calculator' })
  await user.click(within(profit).getByText('Use a selected market price', { selector: 'summary' }))
  expect(within(profit).getByRole('button', { name: 'Use daily report price' })).toBeDisabled()
  expect(requested(fetch, '/seasonality')).toHaveLength(0)
})

test('manual decision uses backend break-even and storage-loss results without forecasting', async () => {
  const user = userEvent.setup()
  let payload: unknown
  const fetch = service({ decision: async (request) => {
    payload = await request.json()
    return jsonResponse(decisionFixture(payload as Record<string, unknown>))
  } })
  page()
  const region = await screen.findByRole('region', { name: 'Sell Now or Wait Advisor' })
  expect(within(region).getByText('Manual selling scenario')).toBeVisible()
  await sellingInputs(region, user)
  await user.click(within(region).getByRole('button', { name: 'Calculate selling scenario' }))
  const result = await within(region).findByRole('region', { name: 'Selling scenario result' })
  expect(result).toHaveTextContent('2,189.47 INR / quintal')
  expect(result).toHaveTextContent('9.5 quintal')
  expect(result).toHaveTextContent('Forecast unavailable')
  await user.click(within(result).getByText('Waiting costs and expected loss', { selector: 'summary' }))
  expect(within(result).getByText('500.000 INR')).toBeVisible()
  expect(payload).toEqual(manual)
  expect(requested(fetch, '/forecast')).toHaveLength(0)
})

test('opts into the approved forecast explicitly and preserves manual price while switching modes', async () => {
  const user = userEvent.setup()
  let payload: Record<string, unknown> | undefined
  service({ approved: true, decision: async (request) => {
    payload = await request.json()
    return jsonResponse(decisionFixture(payload!))
  } })
  page()
  const region = await screen.findByRole('region', { name: 'Sell Now or Wait Advisor' })
  await sellingInputs(region, user)
  const compare = await within(region).findByRole('checkbox', { name: /Compare using the eligible forecast/ })
  await user.click(compare)
  expect(within(region).queryByRole('textbox', { name: /Current selling price/ })).not.toBeInTheDocument()
  await user.click(within(region).getByRole('button', { name: 'Calculate selling scenario' }))
  expect(await within(region).findByText('Waiting may be preferable', { exact: true })).toBeVisible()
  expect(payload).toMatchObject(query)
  expect(payload).not.toHaveProperty('entered_current_price')
  await user.click(compare)
  expect(within(region).getByRole('textbox', { name: /Current selling price/ })).toHaveValue('2000')
  expect(within(region).queryByText('Waiting may be preferable', { exact: true })).not.toBeInTheDocument()
})

test('editing inputs cancels a pending decision and suppresses a late result', async () => {
  const user = userEvent.setup()
  const late = deferred<Response>()
  const fetch = service({ decision: () => late.promise })
  page()
  const region = await screen.findByRole('region', { name: 'Sell Now or Wait Advisor' })
  await sellingInputs(region, user)
  await user.click(within(region).getByRole('button', { name: 'Calculate selling scenario' }))
  await waitFor(() => expect(requested(fetch, '/decision')).toHaveLength(1))
  await input(region, user, 'Expected quantity loss (%)', '0')
  expect(requested(fetch, '/decision')[0].signal.aborted).toBe(true)
  await act(async () => { late.resolve(jsonResponse(decisionFixture(manual))) })
  expect(within(region).queryByRole('region', { name: 'Selling scenario result' })).not.toBeInTheDocument()
})

test('calculates exact profit, conversions, losses and mathematical zero cases', () => {
  expect(parseFixed('१.२५', 3)).toBe(1250n)
  for (const input of ['-1', '', 'Infinity', '1.0001', '1000000001']) expect(parseFixed(input, 3)).toBeNull()
  expect(profitEstimate(2500n, 'tonne', 20_000_000n, 'kg', [2_000_000n, null])).toEqual({
    revenue: 5_000_000n, expenses: 2_000_000n, net: 3_000_000n, incomplete: true, margin: 6000n, returnOnCost: 15000n,
    breakEven: 800n,
  })
  expect(profitEstimate(500_000n, 'kg', 2_000_000_000n, 'quintal', [0n])).toMatchObject({
    revenue: 1_000_000n, incomplete: false, returnOnCost: null,
  })
  expect(profitEstimate(0n, 'quintal', 0n, 'tonne', [5000n])).toMatchObject({
    net: -5000n, margin: null, returnOnCost: -10000n, breakEven: null,
  })
  expect(profitEstimate(1000n, 'kg', 5000n, 'kg', [0n]).revenue).toBe(1n)
})

test('independent calculator keeps incomplete cost results and entered values across theme and language without requests', async () => {
  const user = userEvent.setup()
  const fetch = service()
  page()
  const profit = await screen.findByRole('region', { name: 'Profit and Expense Calculator' })
  await input(profit, user, 'Crop name', 'Owner crop')
  await input(profit, user, 'Saleable harvest quantity', '500')
  await input(profit, user, 'Expected or actual selling price (INR)', '2000')
  await within(profit).findByRole('combobox', { name: 'Harvest quantity unit' })
  await user.selectOptions(within(profit).getByRole('combobox', { name: 'Harvest quantity unit' }), 'kg')
  await user.selectOptions(within(profit).getByRole('combobox', { name: 'Selling price per confirmed unit' }), 'quintal')
  await input(profit, user, 'Seed', '1000')
  await user.click(within(profit).getByRole('button', { name: 'Calculate profit and costs' }))
  expect(within(profit).getByText(/Incomplete estimate/)).toBeVisible()
  expect(within(profit).getByText('9,000.00 INR')).toBeVisible()
  expect(within(profit).getByText('Estimated net profit')).toBeVisible()
  const count = fetch.mock.calls.length
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await user.click(screen.getByRole('button', { name: 'हिंदी' }))
  const translated = screen.getByRole('region', { name: 'लाभ और खर्च कैलकुलेटर' })
  expect(within(translated).getByText('9,000.00 INR')).toBeVisible()
  expect(within(translated).getByRole('textbox', { name: 'फसल का नाम' })).toHaveValue('Owner crop')
  await user.click(screen.getByRole('button', { name: 'English' }))
  const calculator = screen.getByRole('region', { name: 'Profit and Expense Calculator' })
  const seed = within(calculator).getByRole('textbox', { name: 'Seed' })
  const calculate = within(calculator).getByRole('button', { name: 'Calculate profit and costs' })
  await user.clear(seed)
  await user.type(seed, '10000')
  await user.click(calculate)
  expect(within(calculator).getByText('Estimated break-even · no profit or loss')).toBeVisible()
  await user.clear(seed)
  await user.type(seed, '11000')
  await user.click(calculate)
  const result = within(calculator).getByRole('region', { name: 'Profit calculation result' })
  expect(within(result).getByText('Estimated net loss')).toBeVisible()
  expect(within(result).getByText('-1,000.00 INR')).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(count)
})

test('requires an explicit import and preserves an occupied calculator price', async () => {
  const user = userEvent.setup()
  service()
  page()
  const history = screen.getByRole('region', { name: 'Historical price analysis' })
  await user.selectOptions(await within(history).findByRole('combobox', { name: 'Exact market series' }), compatibleFixture.series_id)
  await user.click(await within(history).findByRole('button', { name: /Select .* report for calculators/ }))
  const profit = screen.getByRole('region', { name: 'Profit and Expense Calculator' })
  const price = within(profit).getByRole('textbox', { name: /Expected or actual selling price/ })
  expect(price).toHaveValue('')
  await user.type(price, '1234')
  await user.click(within(profit).getByText('Use a selected market price', { selector: 'summary' }))
  const importHistory = within(profit).getByRole('button', { name: 'Use historical report price' })
  expect(importHistory).toBeDisabled()
  expect(price).toHaveValue('1234')
  await user.clear(price)
  await user.click(importHistory)
  expect(price).toHaveValue('2180.50')
  expect(within(profit).getByRole('combobox', { name: 'Selling price per confirmed unit' })).toHaveValue('quintal')
  expect(within(profit).getByText(/^Verified historical observation · Fixture Onion · Fixture Southern Mandi/, { selector: 'p' })).toBeVisible()
  await user.selectOptions(within(history).getByRole('combobox', { name: 'Exact market series' }), '')
  expect(within(profit).getByText(/This price came from a previously selected report/)).toBeVisible()
  expect(within(profit).queryByRole('button', { name: 'Use historical report price' })).not.toBeInTheDocument()
  expect(price).toHaveValue('2180.50')
  await user.selectOptions(within(history).getByRole('combobox', { name: 'Exact market series' }), compatibleFixture.series_id)
  await within(history).findByRole('button', { name: /Select .* report for calculators/ })
  expect(within(profit).queryByRole('button', { name: 'Use historical report price' })).not.toBeInTheDocument()
})
