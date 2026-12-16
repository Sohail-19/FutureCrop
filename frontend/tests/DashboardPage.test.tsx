// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import type { FarmProfile } from '../src/api/profiles'
import type { SavedScheme, Summary } from '../src/api/schemes'
import { AuthContext } from '../src/auth/useAuth'
import type { AuthState } from '../src/auth/useAuth'
import { ThemeToggle } from '../src/components/ui/ThemeToggle'
import { i18n } from '../src/i18n'
import { moduleNavigation } from '../src/navigation/modules'
import { CropAssessmentProvider } from '../src/pages/crop/CropAssessmentProvider'
import { CropPage } from '../src/pages/crop/CropPage'
import { DashboardPage } from '../src/pages/DashboardPage'
import { WeatherLocationProvider } from '../src/pages/weather/WeatherLocationProvider'
import { WeatherPage } from '../src/pages/weather/WeatherPage'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { advisoryFixture } from './fixtures/advisories'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules, sentinel } from './fixtures/api'
import { cropCatalogFixture, cropModelFixture, haryanaAssessmentFixture, suitabilityFixture } from './fixtures/crop'
import { dailyMarketFixture, marketPage, marketStatusFixture } from './fixtures/market'
import { sampleFarm } from './fixtures/profiles'
import { forecastFixture } from './fixtures/weather'
import { intelligenceFixture, intelligenceSelection } from './fixtures/intelligence'

const guest: AuthState = { status: 'ready', session: {} as Extract<AuthState, { status: 'ready' }>['session'], user: null }
const owner = (uid: string): AuthState => ({ ...guest, user: { uid, getIdToken: async () => 'fixture.' + uid + '.token' } })
const farm = { ...sampleFarm, soil_measurements: { ...sampleFarm.soil_measurements, ph: 7.2 } }
const incomplete: FarmProfile = { ...sampleFarm, farm_name: 'Incomplete farm', coordinates: null, locality: null, state: null,
  district: null, current_crops: [], growing_season: null, irrigation_method: null, soil_type: null }

const date = '2026-12-15'
const description = { text: { en: 'Controlled catalog description', hi: 'परीक्षण विवरण' }, source_ids: ['fixture-source'] }
const scheme: Summary = {
  id: 'fixture-program', name: { en: 'Fixture State Scheme', hi: 'परीक्षण राज्य योजना' },
  department: { en: 'Department fixture', hi: 'परीक्षण विभाग' }, scope: 'state', category: 'soil_health',
  status: 'active', coverage: 'selected_states', states: ['BR'], description, information_url: 'https://example.gov.in/program',
  last_verified: date, primary_beneficiary: description,
  primary_benefit: { ...description, kind: 'nonfinancial', amount: null, unit: null, basis: null },
  freshness: { checked_on: date, review_due_on: '2027-06-15', oldest_source_verification: date,
    information_review_required: false, application_status: 'unverified' },
}
const bookmark: SavedScheme = { scheme_id: scheme.id, saved_at: date + 'T00:00:00Z', catalog_state: 'current',
  scheme: { ...scheme, name: { en: 'Private Bookmark', hi: 'निजी सहेजी गई योजना' } } }
const cropModule = moduleNavigation.find(({ id }) => id === 'crop')!
const weatherModule = moduleNavigation.find(({ id }) => id === 'weather')!

function Destination() {
  const { pathname, hash } = useLocation()
  return <h1>{pathname + hash}</h1>
}

function view(auth: AuthState) {
  return <ThemeProvider><ThemeToggle /><MemoryRouter><AuthContext.Provider value={auth}>
    <WeatherLocationProvider><CropAssessmentProvider><Routes><Route index element={<DashboardPage />} />
      <Route path="/crop" element={<CropPage module={cropModule} />} />
      <Route path="/weather" element={<WeatherPage module={weatherModule} />} />
      <Route path="*" element={<Destination />} />
    </Routes></CropAssessmentProvider></WeatherLocationProvider>
  </AuthContext.Provider></MemoryRouter></ThemeProvider>
}

function api(override?: (request: Request, url: URL) => Response | Promise<Response> | undefined) {
  return mockFetch(async (request) => {
    const url = new URL(request.url)
    const path = url.pathname
    const privateRead = path.endsWith('/farm') || path.endsWith('/schemes/saved')
    expect(request.headers.has('Authorization')).toBe(privateRead)
    expect(request.credentials).toBe('omit')
    const result = override?.(request, url)
    if (result) return result
    if (path.endsWith('/modules')) return jsonResponse({ modules: registryModules, total_planned_features: 64 })
    if (path.endsWith('/farm')) return jsonResponse(farm)
    if (path.endsWith('/schemes/saved')) return jsonResponse({ items: [bookmark], next_after: null })
    if (path.endsWith('/schemes/catalog')) {
      const items = url.searchParams.get('scope') === 'state' ? [scheme] : [
        { ...scheme, name: { en: 'Fixture Central Scheme', hi: 'परीक्षण केंद्रीय योजना' }, scope: 'central', states: [], coverage: 'national' },
      ]
      return jsonResponse({ catalog_version: 'fixture-v1', items, total: items.length, limit: 2, offset: 0 })
    }
    if (path.endsWith('/market/data/status')) return jsonResponse(marketStatusFixture)
    if (path.endsWith('/market/prices/latest')) {
      const response = dailyMarketFixture(new URLSearchParams({ offset: '0', limit: '6' }), 'stale_fallback')
      response.records = response.records.map((item, index) => ({ ...item, series: { ...item.series,
        state: url.searchParams.get('state') ?? item.series.state, commodity: index ? 'Rice' : item.series.commodity } }))
      return jsonResponse({ ...response, pagination: marketPage(url.searchParams, response.records.length) })
    }
    const coordinates = { latitude: Number(url.searchParams.get('latitude')), longitude: Number(url.searchParams.get('longitude')) }
    if (path.endsWith('/weather/forecast')) return jsonResponse(forecastFixture(coordinates))
    if (path.endsWith('/weather/advisories')) return jsonResponse(advisoryFixture(coordinates))
    if (path.endsWith('/weather/intelligence')) return jsonResponse(intelligenceFixture(coordinates, intelligenceSelection(url)))
    if (path.endsWith('/weather/status')) return jsonResponse(registryModules.find(({ id }) => id === 'weather'))
    if (path.endsWith('/crop/status')) return jsonResponse(registryModules.find(({ id }) => id === 'crop'))
    if (path.endsWith('/crop/catalog')) return jsonResponse(cropCatalogFixture)
    if (path.endsWith('/crop/model/status')) return jsonResponse(cropModelFixture)
    if (path.endsWith('/crop/suitability')) return jsonResponse(suitabilityFixture())
    throw new Error('Unexpected Dashboard fixture route')
  })
}

function requestsFor(fetch: ReturnType<typeof api>, suffix: string) {
  return fetch.mock.calls.map(([request]) => request).filter(({ url }) => new URL(url).pathname.endsWith(suffix))
}

const panel = (name: string) => within(screen.getByRole('article', { name }))
const moduleLinks = () => [...screen.getByRole('list', { name: 'Modules' }).querySelectorAll('.module-link')]
const registry = () => within(screen.getByRole('region', { name: 'Platform overview' }))

function expectRegistry(total: number, modules = registryModules) {
  expect(registry().getByText('Registered modules', { selector: 'dt' }).parentElement)
    .toHaveTextContent('Registered modules' + modules.length)
  expect(registry().getByText('Planned features', { selector: 'dt' }).parentElement)
    .toHaveTextContent('Planned features' + total)
  for (const module of modules) {
    const card = screen.getByRole('link', { name: module.name })
    expect(card).toHaveAttribute('href', '/' + module.id)
    expect(within(card).getByText(({ available: 'Available', partial: 'Partially available', planned: 'Planned' })[module.status])).toBeInTheDocument()
    expect(card).toHaveTextContent(module.planned_features + ' planned features')
  }
}

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  await i18n.changeLanguage('en')
})

test('keeps five links available during loading and renders counts from the real registry contract', async () => {
  const pending = deferred<Response>()
  const fetch = api((_, url) => url.pathname.endsWith('/modules') ? pending.promise : undefined)
  render(view(guest))
  expect(registry().getByRole('status')).toHaveTextContent('Loading module metadata…')
  expect(moduleLinks()).toHaveLength(5)
  expect(registry().queryByText('64')).not.toBeInTheDocument()
  await act(async () => pending.resolve(jsonResponse({ modules: registryModules, total_planned_features: 64 })))
  expect(registry().getByRole('status')).toHaveTextContent('5 registered modules, 64 planned features.')
  expectRegistry(64)
  expect(requestsFor(fetch, '/modules')).toHaveLength(1)
})

test('failed discovery retains functional route links and hides live counts', async () => {
  api((_, url) => url.pathname.endsWith('/modules') ? jsonResponse(errorEnvelope('INTERNAL_ERROR'), { status: 500 }) : undefined)
  render(view(guest))
  expect(await registry().findByText('Live module metadata unavailable')).toBeInTheDocument()
  expect(registry().queryByText('Registered modules')).not.toBeInTheDocument()
  expect(screen.queryByText(/^\d+ planned features$/)).not.toBeInTheDocument()
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  expect(moduleLinks()).toHaveLength(5)
  fireEvent.click(screen.getByRole('link', { name: 'AgriWeather Intelligence' }))
  expect(screen.getByRole('heading', { name: 'AgriWeather Intelligence', level: 1 })).toBeInTheDocument()
})

test('rejects invalid discovery and joins the reordered retry result by module ID', async () => {
  const alternate = registryModules.map((module, index) => ({ ...module, planned_features: 20 + index }))
  let calls = 0
  const fetch = api((_, url) => url.pathname.endsWith('/modules') ? jsonResponse(calls++ === 0
    ? { modules: registryModules, total_planned_features: 70 }
    : { modules: [...alternate].reverse(), total_planned_features: 110 }) : undefined)
  render(view(guest))
  expect(await registry().findByText(/unexpected response/)).toBeInTheDocument()
  expect(registry().queryByText('70')).not.toBeInTheDocument()
  expect(registry().queryByText('Registered modules')).not.toBeInTheDocument()
  fireEvent.click(registry().getByRole('button', { name: 'Retry module discovery' }))
  expect(await registry().findByText('110')).toBeInTheDocument()
  expect(moduleLinks().map((card) => card.getAttribute('href'))).toEqual(['/weather', '/crop', '/market', '/schemes', '/assistant'])
  expectRegistry(110, alternate)
  expect(registry().queryByText('Live module metadata unavailable')).not.toBeInTheDocument()
  expect(requestsFor(fetch, '/modules')).toHaveLength(2)
  expect(requestsFor(fetch, '/schemes/catalog')).toHaveLength(1)
})

test('Explore modules focuses the module heading and retains the first actual destination', async () => {
  const user = userEvent.setup()
  api()
  render(view(guest))
  await registry().findByText('64')
  await user.click(screen.getByRole('button', { name: 'Explore modules' }))
  expect(screen.getByRole('heading', { name: 'Modules' })).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('link', { name: 'AgriWeather Intelligence' })).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('heading', { name: 'AgriWeather Intelligence', level: 1 })).toBeInTheDocument()
})

test('guest sees public catalog and all five module links without private data or provider requests', async () => {
  const fetch = api()
  render(view(guest))
  expect(await screen.findByText('Fixture Central Scheme')).toBeInTheDocument()
  expect(await screen.findByText('64')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  const expected = ['/weather', '/crop', '/market', '/schemes', '/assistant']
  const grid = screen.getByRole('list', { name: 'Modules' })
  expect(grid).toHaveClass('md:grid-cols-2')
  expect(within(grid).getAllByRole('article')[0].closest('li')).toHaveClass('md:col-span-2')
  const links = [...grid.querySelectorAll('.module-link')]
  expect(links.map((link) => link.getAttribute('href'))).toEqual(expected)
  expect(fetch.mock.calls.map(([request]) => new URL(request.url).pathname).sort()).toEqual([
    '/preview/api/v1/modules', '/preview/api/v1/schemes/catalog',
  ])
  fireEvent.click(panel('AI Farming Assistant').getByRole('link', { name: 'AI Farming Assistant' }))
  expect(screen.getByRole('heading', { name: '/assistant' })).toBeInTheDocument()
})

test('personalizes from a single private farm read and preserves price and scheme limitations', async () => {
  const fetch = api()
  render(view(owner('first')))
  expect(await screen.findByText(/Demo Greenfield Farm/)).toHaveTextContent('Demo Village')
  expect(screen.getByText('Kharif')).toBeInTheDocument()
  expect(screen.getByText('Rice and Pulses')).toBeInTheDocument()
  expect(await screen.findByText('Fixture State Scheme')).toBeInTheDocument()
  expect(await screen.findByText('Private Bookmark')).toBeInTheDocument()
  expect(panel('Government Schemes Advisor').getAllByText('Opening unverified')).toHaveLength(2)
  expect(panel('Government Schemes Advisor').getByText(/Catalog information only/)).toBeInTheDocument()
  const market = panel('Market Intelligence')
  expect(await market.findByText('Fixture Mandi · Fixture District · Bihar')).toBeInTheDocument()
  expect(market.getByText('Price unit unverified')).toBeInTheDocument()
  expect(market.getByText(/Showing earlier cached reports/)).toBeInTheDocument()
  expect(market.getByText('13 Dec 2026')).toHaveAttribute('datetime', '2026-12-13')
  expect(market.getByText('INR / quintal')).toBeInTheDocument()
  expect(market.getAllByRole('listitem')[0]).toHaveTextContent('Rice')
  const [latest] = requestsFor(fetch, '/market/prices/latest')
  expect(Object.fromEntries(new URL(latest.url).searchParams)).toEqual({ state: 'Bihar', limit: '6', offset: '0', sort: 'newest' })
  const [catalog] = requestsFor(fetch, '/schemes/catalog')
  expect(Object.fromEntries(new URL(catalog.url).searchParams)).toEqual({ scope: 'state', state: 'BR', limit: '2', offset: '0' })
  expect(requestsFor(fetch, '/farm')).toHaveLength(1)
  expect(requestsFor(fetch, '/schemes/saved')).toHaveLength(1)
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(0)
  expect(requestsFor(fetch, '/crop/suitability')).toHaveLength(0)

  fireEvent.click(panel('Government Schemes Advisor').getByRole('link', { name: 'Saved schemes' }))
  expect(screen.getByRole('heading', { name: '/schemes#saved-schemes' })).toBeInTheDocument()
})

test('returns the validated Crop Intelligence assessment to the Dashboard for its current account only', async () => {
  const fetch = api()
  const { rerender } = render(view(owner('first')))
  fireEvent.click(panel('Crop Intelligence').getByRole('link', { name: 'Crop Intelligence' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Use saved farm details' }))
  expect(await screen.findByText('Saved farm profile loaded.')).toBeVisible()
  fireEvent.change(screen.getByRole('combobox', { name: 'State' }), { target: { value: 'Punjab' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /saved pH came from a laboratory/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Assess suitability' }))
  expect(await screen.findByRole('region', { name: 'Ranked crop matches' })).toHaveTextContent('66.7 / 100')
  const [request] = requestsFor(fetch, '/crop/suitability')
  expect(await request.json()).toMatchObject({ site: {
    location: { state: 'Punjab', source: 'manual' }, soil_ph: { value: 7.2, source: 'farm_profile', laboratory_confirmed: true },
  } })
  fireEvent.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(await panel('Crop Intelligence').findByText('Wheat · 66.7 / 100')).toBeInTheDocument()
  expect(panel('Crop Intelligence').getByText('Assessed field · Punjab · Kharif')).toBeInTheDocument()
  fireEvent.click(panel('Crop Intelligence').getByRole('link', { name: 'Review assessment' }))
  expect(screen.getByRole('heading', { name: 'Suitability assessment' })).toHaveFocus()
  expect(screen.getByRole('region', { name: 'Ranked crop matches' })).toHaveTextContent('66.7 / 100')
  fireEvent.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(requestsFor(fetch, '/crop/suitability')).toHaveLength(1)
  rerender(view(owner('second')))
  expect(panel('Crop Intelligence').queryByText('Wheat · 66.7 / 100')).not.toBeInTheDocument()
  rerender(view(owner('first')))
  expect(panel('Crop Intelligence').queryByText('Wheat · 66.7 / 100')).not.toBeInTheDocument()
})

test('an incomplete Haryana assessment remains separate from the saved Uttar Pradesh farm and a failed update clears it', async () => {
  let attempts = 0
  const fetch = api((_, url) => {
    if (url.pathname.endsWith('/farm')) return jsonResponse({ ...farm, state: 'Uttar Pradesh', locality: 'Fixture UP village' })
    if (url.pathname.endsWith('/crop/suitability')) return attempts++ === 0 ? jsonResponse(haryanaAssessmentFixture()) :
      jsonResponse(errorEnvelope('INTERNAL_ERROR'), { status: 500 })
  })
  render(view(owner('first')))
  expect(await screen.findByText(/Fixture UP village/)).toHaveTextContent('Uttar Pradesh')
  fireEvent.click(panel('Crop Intelligence').getByRole('link', { name: 'Crop Intelligence' }))
  await screen.findByRole('option', { name: 'Haryana' })
  fireEvent.change(screen.getByRole('combobox', { name: 'State' }), { target: { value: 'Haryana' } })
  fireEvent.click(screen.getByRole('button', { name: 'Assess suitability' }))
  expect(await screen.findByText('No comparable ranking')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(panel('Crop Intelligence').getByText('Assessed field · Haryana')).toBeInTheDocument()
  expect(panel('Crop Intelligence').getByText('Mustard · Soil type · Input is incompatible')).toBeInTheDocument()
  expect(panel('Crop Intelligence').queryByText(/Uttar Pradesh/)).not.toBeInTheDocument()
  fireEvent.click(panel('Crop Intelligence').getByRole('link', { name: 'Review assessment' }))
  expect(screen.getByRole('link', { name: 'Enter or complete field conditions' })).toHaveAttribute('href', '#crop-fields')
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('Haryana')
  expect(requestsFor(fetch, '/crop/suitability')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Assess suitability' }))
  expect(await screen.findByRole('button', { name: 'Retry assessment' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(panel('Crop Intelligence').queryByText(/Haryana/)).not.toBeInTheDocument()
  expect(panel('Crop Intelligence').queryByText('No comparable ranking')).not.toBeInTheDocument()
})

test('empty Uttar Pradesh coverage shows only a bounded, explicitly central and reviewed fallback', async () => {
  const central = { ...scheme, scope: 'central', states: [], coverage: 'national' } as const
  const fetch = api((_, url) => {
    if (url.pathname.endsWith('/farm')) return jsonResponse({ ...farm, state: 'Uttar Pradesh' })
    if (!url.pathname.endsWith('/schemes/catalog')) return
    const items = url.searchParams.get('scope') === 'state' ? [] : [
      { ...central, id: 'awaiting-review', name: { en: 'Awaiting Review', hi: 'समीक्षा बाकी' },
        freshness: { ...central.freshness, information_review_required: true } },
      { ...central, id: 'other-state', name: { en: 'Notified Elsewhere', hi: 'अन्य क्षेत्र' }, coverage: 'notified_areas', states: ['BR'] },
      { ...central, id: 'verified-one', name: { en: 'Central Scheme One', hi: 'केंद्रीय योजना एक' } },
      { ...central, id: 'verified-two', name: { en: 'Central Scheme Two', hi: 'केंद्रीय योजना दो' } },
      { ...central, id: 'verified-three', name: { en: 'Central Scheme Three', hi: 'केंद्रीय योजना तीन' } },
    ]
    return jsonResponse({ catalog_version: 'fixture-v1', items, total: items.length, limit: Number(url.searchParams.get('limit')), offset: 0 })
  })
  render(view(owner('home')))
  const schemes = panel('Government Schemes Advisor')
  expect(await schemes.findByText('Central Scheme One')).toHaveAttribute('href', 'https://example.gov.in/program')
  expect(schemes.getByRole('heading', { name: 'State schemes for Uttar Pradesh' })).toBeInTheDocument()
  expect(schemes.getByText(/no dedicated state entries/)).toBeInTheDocument()
  expect(schemes.getByRole('heading', { name: 'Central schemes' })).toBeInTheDocument()
  expect(schemes.getByText('Central Scheme Two')).toBeInTheDocument()
  expect(schemes.queryByText(/Awaiting Review|Notified Elsewhere|Central Scheme Three/)).not.toBeInTheDocument()
  expect(schemes.getAllByText('Opening unverified').length).toBeGreaterThanOrEqual(2)
  expect(schemes.getAllByText(/15 Dec 2026/)).toHaveLength(2)
  const queries = requestsFor(fetch, '/schemes/catalog').map(({ url }) => new URL(url).searchParams)
  expect(queries.map((params) => [params.get('scope'), params.get('state'), params.get('limit')])).toEqual([
    ['state', 'UP', '2'], ['central', null, '10'],
  ])
  expect(requestsFor(fetch, '/schemes/recommendations')).toHaveLength(0)
})

test.each([null, incomplete])('handles a missing or incomplete farm profile without assuming location or soil', async (profile) => {
  const fetch = api((_, url) => url.pathname.endsWith('/farm') ? jsonResponse(profile) : undefined)
  render(view(owner('incomplete')))
  expect(await screen.findByText('Fixture Central Scheme')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: profile ? 'Edit farm profile' : 'Open farm profile' })).toHaveAttribute('href', '/farm-profile')
  expect(screen.queryByRole('button', { name: 'Use saved farm location' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Suitability assessment' })).not.toBeInTheDocument()
  expect(requestsFor(fetch, '/market/prices/latest')).toHaveLength(0)
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(0)
  expect(requestsFor(fetch, '/crop/suitability')).toHaveLength(0)
})

test('forecast and irrigation load independently and only after a location choice', async () => {
  let attempts = 0
  const fetch = api((_, url) => url.pathname.endsWith('/weather/forecast') && attempts++ === 0
    ? jsonResponse(errorEnvelope('BAD_GATEWAY'), { status: 502 }) : undefined)
  render(view(owner('weather')))
  const weather = panel('AgriWeather Intelligence')
  const select = await weather.findByRole('button', { name: 'Use saved farm location' })
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(0)
  fireEvent.click(select)
  expect(await weather.findByText('Weather forecast unavailable')).toBeInTheDocument()
  expect(await weather.findByText('Check the fixture conditions before planning.')).toBeInTheDocument()
  expect(await screen.findByText('Fixture State Scheme')).toBeInTheDocument()
  fireEvent.click(weather.getByRole('button', { name: 'Retry forecast' }))
  expect(await weather.findByText('31 °C')).toBeInTheDocument()
  expect(await weather.findByText('Forecast data has expired')).toBeInTheDocument()
  expect(requestsFor(fetch, '/weather/advisories')).toHaveLength(1)
  const query = new URL(requestsFor(fetch, '/weather/forecast')[1].url).searchParams
  expect(Object.fromEntries(query)).toEqual({ latitude: '25.59', longitude: '85.13' })
})

test('guests can select forecast coordinates without loading a private farm', async () => {
  const user = userEvent.setup()
  const fetch = api()
  render(view(guest))
  const weather = panel('AgriWeather Intelligence')
  await user.click(weather.getByText('Search or enter a forecast location'))
  await user.click(await weather.findByText('Enter coordinates manually'))
  await user.type(weather.getByRole('textbox', { name: 'Latitude' }), '28.6')
  await user.type(weather.getByRole('textbox', { name: 'Longitude' }), '77.2')
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(0)
  await user.click(weather.getByRole('button', { name: 'Use coordinates' }))
  expect(await weather.findByText('31 °C')).toBeInTheDocument()
  const [request] = requestsFor(fetch, '/weather/forecast')
  expect(Object.fromEntries(new URL(request.url).searchParams)).toEqual({ latitude: '28.6', longitude: '77.2' })
  expect(requestsFor(fetch, '/farm')).toHaveLength(0)
  expect(requestsFor(fetch, '/schemes/saved')).toHaveLength(0)
  await user.click(weather.getByRole('link', { name: 'AgriWeather Intelligence' }))
  expect(within(await screen.findByRole('region', { name: 'Current conditions' })).getByText('Selected coordinates')).toBeVisible()
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(2)
  expect(new URL(requestsFor(fetch, '/weather/forecast')[1].url).search).toBe(new URL(request.url).search)
  await user.click(screen.getByRole('button', { name: 'Clear forecast location' }))
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(panel('AgriWeather Intelligence').getByText('Choose a location to see the forecast and irrigation guidance.')).toBeVisible()
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(2)
})

test('clearing a Dashboard selection cancels a pending GPS replacement', async () => {
  const user = userEvent.setup()
  const locate = vi.fn<(success: PositionCallback) => void>()
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition: locate } }))
  const fetch = api()
  render(view(owner('weather')))
  const weather = panel('AgriWeather Intelligence')
  await user.click(await weather.findByRole('button', { name: 'Use saved farm location' }))
  expect(await weather.findByText('31 °C')).toBeInTheDocument()
  await user.click(weather.getByText('Search or enter a forecast location'))
  await user.click(await weather.findByRole('button', { name: 'Change location' }))
  await user.click(weather.getByRole('button', { name: 'Use my location' }))
  await user.click(weather.getByRole('button', { name: 'Use coordinates only' }))
  expect(locate).toHaveBeenCalledOnce()
  await user.click(weather.getByRole('button', { name: 'Clear forecast location' }))
  await act(async () => locate.mock.calls[0][0]({ coords: { latitude: 28.6, longitude: 77.2 } } as GeolocationPosition))
  expect(weather.getByText('Choose a location to see the forecast and irrigation guidance.')).toBeVisible()
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(1)
})

test('an unconfigured feed, empty catalog and failed bookmarks leave other navigation usable', async () => {
  const fetch = api((_, url) => {
    if (url.pathname.endsWith('/market/data/status')) return jsonResponse({ ...marketStatusFixture, provider: 'unconfigured' })
    if (url.pathname.endsWith('/schemes/saved')) return jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 })
    if (url.pathname.endsWith('/schemes/catalog')) return jsonResponse({ catalog_version: 'fixture-v1', items: [], total: 0, limit: 2, offset: 0 })
  })
  render(view(owner('partial')))
  expect(await panel('Market Intelligence').findByText(/not configured/i)).toBeInTheDocument()
  expect(await screen.findByText(/no dedicated state entries/)).toBeInTheDocument()
  expect(await screen.findByText(/No central schemes were available/)).toBeInTheDocument()
  expect(await screen.findByText(/Private bookmark storage is temporarily unavailable/)).toBeInTheDocument()
  expect(requestsFor(fetch, '/market/prices/latest')).toHaveLength(0)
  fireEvent.click(panel('Crop Intelligence').getByRole('link', { name: 'Crop Intelligence' }))
  expect(screen.getByRole('heading', { name: 'Crop Intelligence', level: 1 })).toBeInTheDocument()
})

test('account switches discard private data, abort outstanding requests and clear selected farm weather', async () => {
  const lastBookmarks = deferred<Response>()
  const formerForecast = deferred<Response>()
  const fetch = api((request, url) => {
    const token = request.headers.get('Authorization')
    if (url.pathname.endsWith('/farm') && token?.includes('second')) return jsonResponse(incomplete)
    if (url.pathname.endsWith('/schemes/saved')) return token?.includes('first') ? lastBookmarks.promise :
      jsonResponse({ items: [], next_after: null })
    if (url.pathname.endsWith('/weather/forecast')) return formerForecast.promise
  })
  const { rerender } = render(view(owner('first')))
  const weather = panel('AgriWeather Intelligence')
  fireEvent.click(await weather.findByRole('button', { name: 'Use saved farm location' }))
  await waitFor(() => expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(1))
  await waitFor(() => expect(requestsFor(fetch, '/schemes/saved')).toHaveLength(1))
  rerender(view(owner('second')))
  expect(screen.queryByText(/Demo Greenfield Farm/)).not.toBeInTheDocument()
  expect(requestsFor(fetch, '/weather/forecast')[0].signal.aborted).toBe(true)
  expect(requestsFor(fetch, '/schemes/saved')[0].signal.aborted).toBe(true)
  expect(await screen.findByText('Incomplete farm')).toBeInTheDocument()
  await act(async () => {
    lastBookmarks.resolve(jsonResponse({ items: [bookmark], next_after: null }))
    formerForecast.resolve(jsonResponse(forecastFixture(farm.coordinates!)))
  })
  expect(screen.queryByText('Private Bookmark')).not.toBeInTheDocument()
  expect(screen.queryByText('31 °C')).not.toBeInTheDocument()
  rerender(view(guest))
  expect(screen.queryByText('Incomplete farm')).not.toBeInTheDocument()
  expect(requestsFor(fetch, '/farm').map((request) => request.headers.get('Authorization'))).toEqual([
    'Bearer fixture.first.token', 'Bearer fixture.second.token',
  ])
})

test('Hindi and theme switching preserve localized content, navigation order and request counts', async () => {
  const fetch = api()
  render(view(owner('localization')))
  expect(await screen.findByText('Fixture State Scheme')).toBeInTheDocument()
  expect(await screen.findByText('Private Bookmark')).toBeInTheDocument()
  expect(await panel('Market Intelligence').findByText(/Showing earlier cached reports/)).toBeInTheDocument()
  const links = [...document.querySelectorAll('.module-link')].map((link) => link.getAttribute('href'))
  const prior = fetch.mock.calls.length
  fireEvent.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await act(() => i18n.changeLanguage('hi'))
  expect(screen.getByText('परीक्षण राज्य योजना')).toBeInTheDocument()
  expect(screen.getByText('निजी सहेजी गई योजना')).toBeInTheDocument()
  expect(screen.getByText('बिहार की मंडी रिपोर्ट')).toBeInTheDocument()
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  expect([...document.querySelectorAll('.module-link')].map((link) => link.getAttribute('href'))).toEqual(links)
  expect(fetch).toHaveBeenCalledTimes(prior)
})
