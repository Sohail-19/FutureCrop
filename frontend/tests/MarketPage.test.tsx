import { AuthContext } from '../src/auth/useAuth'
import type { AuthState } from '../src/auth/useAuth'
// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { getLatestMarketPrices, getMarketFilters, getMarketHistory, getMarketSeries, getMarketStatus } from '../src/api/market'
import { LanguageToggle } from '../src/components/ui/LanguageToggle'
import { ThemeToggle } from '../src/components/ui/ThemeToggle'
import { i18n } from '../src/i18n'
import { moduleNavigation } from '../src/navigation/modules'
import { MarketPage } from '../src/pages/market/MarketPage'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules } from './fixtures/api'
import { compatibleFixture, dailyMarketFixture, datasetVersion, fixtureMarketResponse, historyMarketFixture,
  historySeries, marketFixture, marketPage, marketStatusFixture } from './fixtures/market'

vi.mock('../src/pages/market/MarketChart', () => ({
  default: () => <div data-testid="chart-fixture">Chart fixture</div>,
}))

const module = moduleNavigation.find(({ id }) => id === 'market')!
const latest = '/api/v1/market/prices/latest'
const filters = '/api/v1/market/filters'
const history = '/api/v1/market/prices/history'
const series = '/api/v1/market/series'
const status = '/api/v1/market/data/status'
const aiInsights = '/api/v1/assistant/market-insights'

function services(override?: (url: URL, request: Request) => Response | Promise<Response> | undefined) {
  return mockFetch(async (request) => {
    expect(request.credentials).toBe('omit')
    const url = new URL(request.url)
    expect(request.headers.has('Authorization')).toBe(url.pathname === '/preview' + aiInsights)
    if (url.pathname.endsWith('/market/status')) return jsonResponse(registryModules[2])
    return override?.(url, request) ?? jsonResponse(fixtureMarketResponse(url))
  })
}

function renderPage(auth: AuthState = { status: 'unconfigured' }) {
  return render(<ThemeProvider><LanguageToggle /><ThemeToggle /><MemoryRouter><AuthContext.Provider value={auth}>
    <MarketPage module={module} />
  </AuthContext.Provider></MemoryRouter></ThemeProvider>)
}

function requestsFor(fetch: ReturnType<typeof mockFetch>, path: string) {
  return fetch.mock.calls.map(([request]) => request).filter((request) => new URL(request.url).pathname.endsWith(path))
}

beforeEach(async () => {
  localStorage.clear()
  await i18n.changeLanguage('en')
})

test('validates every market contract and rejects broken identity, units, links and pagination', async () => {
  services()
  await expect(getMarketStatus()).resolves.toMatchObject({ snapshot_state: 'local_only' })
  await expect(getMarketFilters({ scope: 'daily_provider', limit: 12, offset: 0 })).resolves.toHaveProperty('options')
  await expect(getMarketSeries({ offset: 0, limit: 1 })).resolves.toHaveProperty('records')
  const query = { limit: 12, offset: 0, sort: 'newest' } as const
  await expect(getLatestMarketPrices(query)).resolves.toMatchObject({ sort_scope: 'provider_page' })
  const historyQuery = { series_id: compatibleFixture.series_id, start_date: '2026-12-01', end_date: '2026-12-13', offset: 0, limit: 100 }
  await expect(getMarketHistory(historyQuery)).resolves.toMatchObject({ window: { observed_days: 2 } })

  const invalidResponse = { kind: 'invalid_response' }
  for (const invalid of ['currency', 'pagination', 'link', 'price', 'date'] as const) {
    services((url) => {
      const data = dailyMarketFixture(url.searchParams)
      if (invalid === 'currency') data.records[0].series = { ...data.records[0].series, price_unit_verified: true }
      if (invalid === 'pagination') data.pagination.next_offset = 10_001
      if (invalid === 'link') data.source = { ...data.source, source_url: 'https://private:value@example.test' }
      if (invalid === 'price') data.records[0].modal_price = 'NaN'
      if (invalid === 'date') data.records[0].observation_date = '2026-02-31'
      return jsonResponse(data)
    })
    await expect(getLatestMarketPrices(query)).rejects.toMatchObject(invalidResponse)
  }
  services((url) => {
    const data = historyMarketFixture(url.searchParams)
    data.series = { ...data.series, series: { ...data.series.series, series_id: '0'.repeat(64) } }
    return jsonResponse(data)
  })
  await expect(getMarketHistory(historyQuery)).rejects.toMatchObject(invalidResponse)
})

test('renders official report fields and original timestamps while withholding unknown units and mismatched history', async () => {
  const user = userEvent.setup()
  const fetch = services()
  renderPage()
  const table = await screen.findByRole('table', { name: 'Latest mandi prices' })
  const row = within(table).getByRole('row', { name: /Fixture Potato/ })
  expect(row).toHaveTextContent('Fixture Mandi · Fixture District · Fixture North')
  expect(row).toHaveTextContent('1,950.00')
  expect(row).toHaveTextContent('2,180.50')
  expect(row).toHaveTextContent('2,400.00')
  expect(row).toHaveTextContent('Price unit unverified')
  expect(row).not.toHaveTextContent('quintal')
  expect(row.querySelector('time')).toHaveAttribute('datetime', '2026-12-13')
  const latestPanel = screen.getByRole('region', { name: 'Latest mandi prices' })
  expect(latestPanel.querySelector('time[datetime*="T05:06:07"]')).toBeInTheDocument()
  await user.click(within(row).getByRole('button'))
  const detail = screen.getByRole('region', { name: 'Selected observation' })
  expect(within(detail).getByRole('heading')).toHaveFocus()
  expect(within(detail).getByText('The price denominator is unknown.', { exact: false })).toBeVisible()
  expect(within(detail).getByRole('link', { name: 'Synthetic provider fixture' })).toHaveAttribute('href', 'https://provider.example.test/daily')
  expect(within(row).getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  expect(await within(detail).findByText('No compatible historical series is available for this report.')).toBeVisible()
  expect(within(detail).queryByRole('link', { name: 'Open matching history' })).not.toBeInTheDocument()
  const request = requestsFor(fetch, series).find((request) => new URL(request.url).searchParams.has('series_id'))
  expect(new URL(request!.url).searchParams.get('series_id')).toBe('a'.repeat(64))
})

test('batches dependent filter edits and keeps sort and pagination scoped to the provider page', async () => {
  const user = userEvent.setup()
  const fetch = services()
  renderPage()
  const panel = screen.getByRole('region', { name: 'Latest-price filters' })
  await within(panel).findByRole('option', { name: 'Fixture North' })
  await user.selectOptions(within(panel).getByRole('combobox', { name: 'State' }), 'Fixture North')
  expect(within(panel).queryByRole('option', { name: 'Fixture South District' })).not.toBeInTheDocument()
  await user.selectOptions(within(panel).getByRole('combobox', { name: 'District' }), 'Fixture District')
  const scope = within(panel).getAllByRole('status').find((element) => element.textContent?.includes('Applied filters'))!
  expect(scope).toHaveTextContent('Apply filters to update the reports.')
  expect(scope).not.toHaveTextContent('District: Fixture District')
  expect(requestsFor(fetch, latest)).toHaveLength(1)
  expect(requestsFor(fetch, filters)).toHaveLength(1)
  await user.click(within(panel).getByRole('button', { name: 'Apply filters' }))
  await waitFor(() => expect(new URL(requestsFor(fetch, latest).at(-1)!.url).searchParams.get('district')).toBe('Fixture District'))
  expect(scope).toHaveTextContent('District: Fixture District')
  expect(scope).not.toHaveTextContent('Apply filters to update the reports.')
  await user.click(within(panel).getByRole('button', { name: 'Clear filters' }))
  const daily = screen.getByRole('region', { name: 'Latest mandi prices' })
  await user.click(await within(daily).findByRole('button', { name: 'Next' }))
  await user.selectOptions(within(daily).getByRole('combobox', { name: 'Sort current page' }), 'oldest')
  await waitFor(() => {
    const query = new URL(requestsFor(fetch, latest).at(-1)!.url).searchParams
    expect(query.get('sort')).toBe('oldest')
    expect(query.get('offset')).toBe('12')
  })
  expect(daily).toHaveTextContent('Sorting applies to this provider page only.')
  await user.click(await within(daily).findByRole('button', { name: 'Previous' }))
  await waitFor(() => expect(new URL(requestsFor(fetch, latest).at(-1)!.url).searchParams.get('offset')).toBe('0'))
})

test('distinguishes absent prices from verified amounts and keeps a selected report exact across sorting', async () => {
  const user = userEvent.setup()
  services((url) => {
    if (!url.pathname.endsWith(latest)) return
    const payload = dailyMarketFixture(url.searchParams)
    const verified = payload.records.find(({ series }) => series.series_id === compatibleFixture.series_id)!
    verified.min_price = null
    verified.max_price = null
    return jsonResponse(payload)
  })
  renderPage()
  const latestPanel = within(screen.getByRole('region', { name: 'Latest mandi prices' }))
  const table = within(await latestPanel.findByRole('table'))
  const verified = within(table.getByRole('row', { name: /Fixture Onion/ }))
  expect(verified.getAllByText('Not reported')).toHaveLength(2)
  expect(verified.getByText('INR / quintal')).toBeVisible()
  expect(verified.getByRole('button')).toHaveClass('whitespace-nowrap')
  await user.click(verified.getByRole('button'))
  await user.selectOptions(latestPanel.getByRole('combobox', { name: 'Sort current page' }), 'oldest')
  expect(within(await latestPanel.findByRole('table')).getByRole('button', { name: /View report for Fixture Onion/ }))
    .toHaveAttribute('aria-pressed', 'true')
  const detail = within(screen.getByRole('region', { name: 'Selected observation' }))
  expect(detail.getAllByText('Not reported')).toHaveLength(2)
  expect(detail.getByText('Local', { exact: true })).toBeVisible()
  expect(detail.getByText('FAQ', { exact: true })).toBeVisible()
})

test('an empty filtered provider page keeps its scope explicit and still offers pagination', async () => {
  const user = userEvent.setup()
  services((url) => {
    if (url.pathname.endsWith(latest) && url.searchParams.has('state')) {
      const payload = dailyMarketFixture(url.searchParams)
      return jsonResponse({ ...payload, records: [], pagination: marketPage(url.searchParams, 0, 13) })
    }
  })
  renderPage()
  const panel = within(screen.getByRole('region', { name: 'Latest-price filters' }))
  await user.selectOptions(panel.getByRole('combobox', { name: 'State' }), await panel.findByRole('option', { name: 'Fixture North' }))
  await user.click(panel.getByRole('button', { name: 'Apply filters' }))
  const daily = within(screen.getByRole('region', { name: 'Latest mandi prices' }))
  expect(await daily.findByText(/matching reports may exist elsewhere/)).toBeVisible()
  expect(daily.getByRole('button', { name: 'Next' })).toBeEnabled()
  expect(daily.queryByRole('table')).not.toBeInTheDocument()
})

test('AI insights wait for consent and a click, cancel on a different report of the same series, and retain quota cooldown', async () => {
  const user = userEvent.setup()
  const first = deferred<Response>()
  const posts: Request[] = []
  const fetch = services((url, request) => {
    if (url.pathname.endsWith(latest)) {
      const payload = dailyMarketFixture(url.searchParams)
      const earlier = { ...payload.records[0], observation_date: '2026-12-10', days_since_observed: 4 }
      return jsonResponse({ ...payload, records: [...payload.records, earlier],
        pagination: marketPage(url.searchParams, 3, 13) })
    }
    if (url.pathname.endsWith(aiInsights)) {
      posts.push(request)
      return posts.length === 1 ? first.promise : jsonResponse({
        status: 'fallback', reason: 'quota', retry_after_seconds: 60, evidence: [], selected_evidence_ids: [],
      })
    }
  })
  renderPage({ status: 'ready', user: { uid: 'market-owner-fixture', getIdToken: async () => 'market.fixture.token' },
    session: {} as Extract<AuthState, { status: 'ready' }>['session'] })
  const table = within(await screen.findByRole('table', { name: 'Latest mandi prices' }))
  await user.click(table.getByRole('button', { name: /View report for Fixture Potato.*13 Dec 2026/ }))
  const ai = within(await screen.findByRole('region', { name: 'AI-assisted market insights' }))
  const generate = 'Generate AI insights'
  expect(ai.getByRole('button', { name: generate })).toBeDisabled()
  expect(ai.getByText('Price unit unverified')).toBeVisible()
  expect(posts).toHaveLength(0)
  await user.click(ai.getByRole('checkbox', { name: /18 or older/ }))
  expect(posts).toHaveLength(0)
  await user.click(ai.getByRole('button', { name: generate }))
  await waitFor(() => expect(posts).toHaveLength(1))
  expect(posts[0].headers.get('Authorization')).toBe('Bearer market.fixture.token')
  const body = await posts[0].clone().json()
  expect(Object.keys(body.selection).sort()).toEqual(['commodity', 'district', 'grade', 'horizon_days', 'market',
    'series_id', 'state', 'variety'])
  expect(body.selection.series_id).toBe(marketFixture.series_id)
  expect(body.privacy_acknowledged).toBe(true)

  await user.click(table.getByRole('button', { name: /View report for Fixture Potato.*10 Dec 2026/ }))
  expect(posts[0].signal.aborted).toBe(true)
  expect(posts).toHaveLength(1)
  expect(ai.getByText('10 Dec 2026')).toBeVisible()
  await act(async () => first.resolve(jsonResponse({
    status: 'fallback', reason: 'configuration', evidence: [], selected_evidence_ids: [],
  })))
  expect(ai.queryByText(/Gemini rejected/)).not.toBeInTheDocument()

  await user.click(ai.getByRole('button', { name: generate }))
  expect(await ai.findByText('Gemini has reached its provider quota.')).toBeVisible()
  expect(ai.getByRole('button', { name: 'Retry AI insights' })).toBeDisabled()
  await user.click(table.getByRole('button', { name: /View report for Fixture Onion/ }))
  expect(ai.getByRole('button', { name: generate })).toBeDisabled()
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await user.click(screen.getByRole('button', { name: 'हिंदी' }))
  expect(screen.getByRole('heading', { name: 'AI-सहायता वाले मंडी विश्लेषण' })).toBeVisible()
  expect(requestsFor(fetch, aiInsights)).toHaveLength(2)
})

test('selects exact dated history, exposes reporting gaps, and retains selection without locale or theme requests', async () => {
  const user = userEvent.setup()
  const fetch = services()
  renderPage()
  const explorer = await screen.findByRole('region', { name: 'Historical price analysis' })
  const exact = await within(explorer).findByRole('combobox', { name: 'Exact market series' })
  await user.selectOptions(exact, compatibleFixture.series_id)
  expect(await within(explorer).findByText('Days without reports')).toBeVisible()
  expect(explorer).toHaveTextContent('Local research data.')
  expect(explorer).toHaveTextContent('88')
  expect(await within(explorer).findByTestId('chart-fixture')).toBeVisible()
  await user.click(within(explorer).getByText('Reported prices table', { selector: 'summary' }))
  expect(within(explorer).getByRole('table')).toHaveTextContent('2,180.50')
  expect(within(explorer).getByRole('table').querySelectorAll('tbody tr')).toHaveLength(2)
  const requests = fetch.mock.calls.length
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await user.click(screen.getByRole('button', { name: 'हिंदी' }))
  const translated = screen.getByRole('region', { name: 'ऐतिहासिक भाव का विश्लेषण' })
  expect(within(translated).getByRole('combobox', { name: 'सटीक मंडी शृंखला' })).toHaveValue(compatibleFixture.series_id)
  expect(within(translated).getByText('रिपोर्ट के बिना दिन')).toBeVisible()
  expect(requestsFor(fetch, history)).toHaveLength(1)
  expect(fetch).toHaveBeenCalledTimes(requests)
})

test('a blocked snapshot offers no historical requests and stale observations retain retrieval time', async () => {
  const fetch = services((url) => {
    if (url.pathname.endsWith(status)) return jsonResponse({ ...marketStatusFixture, snapshot_state: 'production_blocked', snapshot: null })
    if (url.pathname.endsWith(latest)) return jsonResponse(dailyMarketFixture(url.searchParams, 'stale_fallback'))
  })
  renderPage()
  expect(await screen.findByText(/An approved historical snapshot is not available/)).toBeVisible()
  const latestPrices = screen.getByRole('region', { name: 'Latest mandi prices' })
  expect(await within(latestPrices).findByText(/The provider could not refresh/)).toBeVisible()
  expect(requestsFor(fetch, series)).toHaveLength(0)
  expect(requestsFor(fetch, history)).toHaveLength(0)
  expect(latestPrices.querySelector('time[datetime*="T05:06:07"]')).toBeInTheDocument()
})

test('lists original dated reports without charting when the historical price unit is unknown', async () => {
  const user = userEvent.setup()
  const unknown = { ...historySeries, series: marketFixture,
    quality: { ...historySeries.quality, historical_visualization: false, verified_unit_observations: 0 } }
  services((url) => {
    if (url.pathname.endsWith(series)) return jsonResponse({ dataset_version: datasetVersion,
      records: [unknown], pagination: marketPage(url.searchParams, 1) })
    if (url.pathname.endsWith(history)) return jsonResponse(historyMarketFixture(url.searchParams, unknown))
  })
  renderPage()
  const explorer = screen.getByRole('region', { name: 'Historical price analysis' })
  await user.selectOptions(await within(explorer).findByRole('combobox', { name: 'Exact market series' }), marketFixture.series_id)
  expect(await within(explorer).findByText(/A chart and quantitative comparisons are unavailable/)).toBeVisible()
  expect(within(explorer).getByRole('table')).toHaveTextContent('2,180.50')
  expect(within(explorer).queryByTestId('chart-fixture')).not.toBeInTheDocument()
})

test('shows safe provider errors and allows a real retry of the same request', async () => {
  const user = userEvent.setup()
  let failures = 1
  services((url) => {
    if (url.pathname.endsWith(latest) && failures-- > 0) return jsonResponse(errorEnvelope('BAD_GATEWAY'), { status: 502 })
  })
  renderPage()
  expect(await screen.findByText('Latest mandi prices unavailable')).toBeVisible()
  expect(screen.queryByText('harmless-private-fixture-value')).not.toBeInTheDocument()
  const daily = screen.getByRole('region', { name: 'Latest mandi prices' })
  await user.click(within(daily).getByRole('button', { name: 'Try again' }))
  expect(await within(daily).findByRole('table')).toBeVisible()
})

test('aborts a superseded sort request and never renders its late payload', async () => {
  const user = userEvent.setup()
  const delayed = deferred<Response>()
  const fetch = services((url) => url.pathname.endsWith(latest) && url.searchParams.get('sort') === 'newest' ? delayed.promise : undefined)
  renderPage()
  await waitFor(() => expect(requestsFor(fetch, latest)).toHaveLength(1))
  const first = requestsFor(fetch, latest)[0]
  await user.selectOptions(screen.getByRole('combobox', { name: 'Sort current page' }), 'oldest')
  const table = await screen.findByRole('table', { name: 'Latest mandi prices' })
  expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Fixture Onion')
  expect(first.signal.aborted).toBe(true)
  await act(async () => { delayed.resolve(jsonResponse(dailyMarketFixture(new URL(first.url).searchParams))) })
  expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Fixture Onion')
})
