// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import type { FarmProfile } from '../src/api/profiles'
import type { ModuleMetadata } from '../src/api/types'
import type { SavedScheme, Summary } from '../src/api/schemes'
import { AuthContext } from '../src/auth/useAuth'
import type { AuthState } from '../src/auth/useAuth'
import { AuthPage } from '../src/auth/AuthPage'
import { ThemeToggle } from '../src/components/ui/ThemeToggle'
import { i18n } from '../src/i18n'
import { moduleNavigation } from '../src/navigation/modules'
import { CropAssessmentProvider } from '../src/pages/crop/CropAssessmentProvider'
import { CropPage } from '../src/pages/crop/CropPage'
import { DashboardPage } from '../src/pages/DashboardPage'
import { AssistantDraftProvider } from '../src/pages/assistant/AssistantDraftProvider'
import { AssistantPage } from '../src/pages/assistant/AssistantPage'
import { WeatherLocationProvider } from '../src/pages/weather/WeatherLocationProvider'
import { WeatherPage } from '../src/pages/weather/WeatherPage'
import { weatherLocationSessionKey } from '../src/pages/weather/weatherLocationSession'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { advisoryFixture } from './fixtures/advisories'
import { assistantAvailability, assistantReply } from './fixtures/assistant'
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
const assistantModule = moduleNavigation.find(({ id }) => id === 'assistant')!

function Destination() {
  const { pathname, hash } = useLocation()
  return <h1>{pathname + hash}</h1>
}

function HistoryControls() {
  const navigate = useNavigate()
  const location = useLocation()
  return <>
    <button type="button" onClick={() => void navigate(-1)}>Back in fixture history</button>
    <button type="button" onClick={() => void navigate(1)}>Forward in fixture history</button>
    <output data-testid="fixture-route-state">{JSON.stringify(location.state)}</output>
  </>
}

function view(auth: AuthState, assistant = false) {
  return <ThemeProvider><ThemeToggle /><MemoryRouter><AuthContext.Provider value={auth}>
    <WeatherLocationProvider><CropAssessmentProvider><AssistantDraftProvider>
      {assistant && <HistoryControls />}
      <Routes><Route index element={<DashboardPage />} />
      <Route path="/crop" element={<CropPage module={cropModule} />} />
      <Route path="/weather" element={<WeatherPage module={weatherModule} />} />
      {assistant && <Route path="/assistant" element={<AssistantPage module={assistantModule} />} />}
      {assistant && <Route path="/login" element={<AuthPage action="login" />} />}
      <Route path="*" element={<Destination />} />
    </Routes></AssistantDraftProvider></CropAssessmentProvider></WeatherLocationProvider>
  </AuthContext.Provider></MemoryRouter></ThemeProvider>
}

function api(override?: (request: Request, url: URL) => Response | Promise<Response> | undefined) {
  return mockFetch(async (request) => {
    const url = new URL(request.url)
    const path = url.pathname
    const privateRead = path.endsWith('/farm') || path.endsWith('/schemes/saved') || path.includes('/assistant/conversations') || path.endsWith('/assistant/chat')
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
    if (path.endsWith('/assistant/status')) return jsonResponse(registryModules.find(({ id }) => id === 'assistant'))
    if (path.endsWith('/assistant/chat/status')) return jsonResponse(assistantAvailability)
    if (path.endsWith('/assistant/conversations') && request.method === 'GET') return jsonResponse({ items: [], next_after: null })
    throw new Error('Unexpected Dashboard fixture route')
  })
}

function requestsFor(fetch: ReturnType<typeof api>, suffix: string) {
  return fetch.mock.calls.map(([request]) => request).filter(({ url }) => new URL(url).pathname.endsWith(suffix))
}

const panel = (name: string) => within(screen.getByRole('article', { name }))
const moduleLinks = () => [...screen.getByRole('list', { name: 'Modules' }).querySelectorAll('.module-link')]
const registry = () => within(screen.getByRole('region', { name: 'Platform overview' }))

function expectRegistry(modules: readonly ModuleMetadata[] = registryModules) {
  expect(registry().getByRole('status')).toHaveTextContent('Module information loaded.')
  expect(moduleLinks()).toHaveLength(5)
  for (const module of modules) {
    const card = screen.getByRole('link', { name: module.name })
    expect(card).toHaveAttribute('href', '/' + module.id)
    expect(within(card).queryByText(/^(Some tools available|Tools available)$/)).not.toBeInTheDocument()
    if (module.status === 'planned') expect(within(card).getByText('Tools unavailable')).toBeInTheDocument()
    expect(card).not.toHaveTextContent(/planned features/i)
  }
}

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  delete document.documentElement.dataset.themePreference
  delete document.documentElement.dataset.theme
  await i18n.changeLanguage('en')
})

test('keeps five links available during loading and renders capability statuses from the real registry contract', async () => {
  const pending = deferred<Response>()
  const fetch = api((_, url) => url.pathname.endsWith('/modules') ? pending.promise : undefined)
  render(view(guest))
  expect(registry().getByRole('status')).toHaveTextContent('Loading module information…')
  expect(moduleLinks()).toHaveLength(5)
  expect(registry().queryByText('64')).not.toBeInTheDocument()
  await act(async () => pending.resolve(jsonResponse({ modules: registryModules, total_planned_features: 64 })))
  expect(registry().getByRole('status')).toHaveTextContent('Module information loaded.')
  expectRegistry()
  expect(requestsFor(fetch, '/modules')).toHaveLength(1)
})

test('failed discovery retains functional route links and hides live counts', async () => {
  api((_, url) => url.pathname.endsWith('/modules') ? jsonResponse(errorEnvelope('INTERNAL_ERROR'), { status: 500 }) : undefined)
  render(view(guest))
  expect(await registry().findByText('Module information unavailable')).toBeInTheDocument()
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
  fireEvent.click(registry().getByRole('button', { name: 'Retry module information' }))
  expect(await registry().findByText('Module information loaded.')).toBeInTheDocument()
  expect(moduleLinks().map((card) => card.getAttribute('href'))).toEqual(['/weather', '/crop', '/market', '/schemes', '/assistant'])
  expectRegistry(alternate)
  expect(registry().queryByText('Module information unavailable')).not.toBeInTheDocument()
  expect(requestsFor(fetch, '/modules')).toHaveLength(2)
  expect(requestsFor(fetch, '/schemes/catalog')).toHaveLength(1)
})

test('Explore modules focuses the module heading and retains the first actual destination', async () => {
  const user = userEvent.setup()
  api()
  render(view(guest))
  await registry().findByText('Module information loaded.')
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
  expect(await screen.findByText('Module information loaded.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  const expected = ['/weather', '/crop', '/market', '/schemes', '/assistant']
  const grid = screen.getByRole('list', { name: 'Modules' })
  expect(grid).toHaveClass('module-bento')
  expect(within(grid).getAllByRole('article')[0].closest('li')).toHaveClass('module-featured')
  const links = [...grid.querySelectorAll('.module-link')]
  expect(links.map((link) => link.getAttribute('href'))).toEqual(expected)
  expect(fetch.mock.calls.map(([request]) => new URL(request.url).pathname).sort()).toEqual([
    '/preview/api/v1/modules', '/preview/api/v1/schemes/catalog',
  ])
  fireEvent.click(panel('AI Farming Assistant').getByRole('link', { name: 'AI Farming Assistant' }))
  expect(screen.getByRole('heading', { name: '/assistant' })).toBeInTheDocument()
})

test('the Assistant preview offers three localized questions without requesting Assistant data', async () => {
  const fetch = api()
  render(view(owner('assistant-preview'), true))
  const assistant = panel('AI Farming Assistant')
  const starters = within(assistant.getByRole('region', { name: 'Try a question' }))
  expect(starters.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'What does a Soil Health Card tell me?',
    'How do I compare irrigation systems for a small farm?',
    'What does modal mandi price mean?',
  ])
  expect(assistant.getByRole('link', { name: 'AI Farming Assistant' })).toHaveAttribute('href', '/assistant')
  fireEvent.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await act(() => i18n.changeLanguage('hi'))
  const localized = within(screen.getByRole('region', { name: 'कोई प्रश्न चुनें' }))
  expect(localized.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'मृदा स्वास्थ्य कार्ड में क्या जानकारी मिलती है?',
    'छोटे खेत की सिंचाई प्रणालियों की तुलना कैसे करें?',
    'मंडी का प्रचलित भाव क्या होता है?',
  ])
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  expect(fetch.mock.calls.some(([request]) => request.url.includes('/assistant/'))).toBe(false)
  fireEvent.click(localized.getByRole('link', { name: 'मंडी का प्रचलित भाव क्या होता है?' }))
  expect(await screen.findByRole('textbox', { name: 'आपका प्रश्न' })).toHaveValue('मंडी का प्रचलित भाव क्या होता है?')
  expect(fetch.mock.calls.every(([request]) => request.method === 'GET')).toBe(true)
})

test('a keyboard-activated shortcut prefills an editable temporary draft once and requires acknowledgment and Send', async () => {
  const user = userEvent.setup()
  const fetch = api()
  render(view(owner('keyboard-starter'), true))
  const question = 'What does a Soil Health Card tell me?'
  const link = panel('AI Farming Assistant').getByRole('link', { name: question })
  link.focus()
  await user.keyboard('{Enter}')

  const composer = await screen.findByRole('textbox', { name: 'Your question' })
  expect(composer).toHaveValue(question)
  expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: /18 or older/ })).not.toBeChecked()
  await user.click(screen.getByRole('checkbox', { name: /18 or older/ }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send question' })).toBeEnabled())
  expect(screen.getByTestId('fixture-route-state')).toHaveTextContent('null')
  expect(fetch.mock.calls.every(([request]) => request.method === 'GET')).toBe(true)

  await user.clear(composer)
  await user.click(screen.getByRole('button', { name: 'Back in fixture history' }))
  expect(panel('AI Farming Assistant').getByRole('link', { name: question })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Forward in fixture history' }))
  expect(await screen.findByRole('textbox', { name: 'Your question' })).toHaveValue('')
  expect(fetch.mock.calls.every(([request]) => request.method === 'GET')).toBe(true)
})

test('a Dashboard prompt protects a saved-chat draft and clears farm context only on confirmed replacement', async () => {
  const id = 'b8f8ab4f-06e4-468c-a63f-09f2b7b9b44b'
  const item = { id, title: 'Saved field notes', created_at: date + 'T00:00:00Z', updated_at: date + 'T00:00:00Z', turn_count: 0 }
  const fetch = api((request, url) => {
    if (url.pathname.endsWith('/assistant/conversations') && request.method === 'GET') return jsonResponse({ items: [item], next_after: null })
    if (url.pathname.endsWith('/conversations/' + id)) return jsonResponse({ conversation: item, turns: [], next_before: null })
    if (url.pathname.endsWith('/assistant/chat') && request.method === 'POST') return jsonResponse(assistantReply())
  })
  const user = userEvent.setup()
  render(view(owner('draft-owner'), true))
  await user.click(panel('AI Farming Assistant').getByRole('link', { name: 'AI Farming Assistant' }))
  expect(await screen.findByRole('textbox', { name: 'Your question' })).toHaveValue('')
  await user.click(await screen.findByRole('button', { name: 'Saved field notes' }))
  expect(await screen.findByText('Saved to your private account')).toBeVisible()
  await user.click(screen.getByRole('checkbox', { name: 'Use my farm context' }))
  await user.type(screen.getByRole('textbox', { name: 'Your question' }), 'Unsent note for my saved conversation')
  const question = 'What does modal mandi price mean?'

  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  await user.click(panel('AI Farming Assistant').getByRole('link', { name: question }))
  expect(await screen.findByText('You have an unsent draft')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Keep my draft' }))
  expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('Unsent note for my saved conversation')
  expect(screen.getByText('Saved to your private account')).toBeVisible()
  expect(screen.getByRole('checkbox', { name: 'Use my farm context' })).toBeChecked()

  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  await user.click(panel('AI Farming Assistant').getByRole('link', { name: question }))
  await user.click(screen.getByRole('button', { name: 'Replace draft and start a new chat' }))
  expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue(question)
  expect(screen.queryByText('Saved to your private account')).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Use my farm context' })).not.toBeChecked()
  expect(fetch.mock.calls.every(([request]) => request.method === 'GET')).toBe(true)

  await user.click(screen.getByRole('checkbox', { name: /18 or older/ }))
  await user.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByText(assistantReply().claims[0].text)).toBeVisible()
  const requests = fetch.mock.calls.map(([request]) => request).filter((request) => request.method !== 'GET')
  expect(requests).toHaveLength(1)
  const body = await requests[0].json()
  expect(body).toMatchObject({ question, temporary_id: expect.any(String), use_farm_context: false })
  expect(body).not.toHaveProperty('conversation_id')
})

test('a guest prompt survives sign-in, but a private draft cannot cross accounts', async () => {
  const fetch = api()
  const user = userEvent.setup()
  const { rerender } = render(view(guest, true))
  const question = 'How do I compare irrigation systems for a small farm?'
  await user.click(panel('AI Farming Assistant').getByRole('link', { name: question }))
  expect(screen.getByRole('heading', { name: 'Sign in to ask a question' })).toBeVisible()
  expect(requestsFor(fetch, '/assistant/conversations')).toHaveLength(0)
  await user.click(screen.getByRole('link', { name: 'Sign in' }))
  expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  rerender(view(owner('first-starter-owner'), true))
  const composer = await screen.findByRole('textbox', { name: 'Your question' })
  expect(composer).toHaveValue(question)
  expect(screen.getByTestId('fixture-route-state')).toHaveTextContent('null')

  await user.type(composer, ' Private note')
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  rerender(view(guest, true))
  rerender(view(owner('second-starter-owner'), true))
  await user.click(panel('AI Farming Assistant').getByRole('link', { name: 'AI Farming Assistant' }))
  expect(await screen.findByRole('textbox', { name: 'Your question' })).toHaveValue('')
  expect(screen.queryByText('You have an unsent draft')).not.toBeInTheDocument()
  expect(fetch.mock.calls.every(([request]) => request.method === 'GET')).toBe(true)
})

test('personalizes from a single private farm read and preserves price and scheme limitations', async () => {
  const fetch = api()
  render(view(owner('first')))
  expect((await screen.findByText('Demo Greenfield Farm', { selector: 'strong' })).parentElement).toHaveTextContent('Demo Village')
  expect(within(screen.getByRole('region', { name: 'Farm profile' })).getByText('Kharif')).toBeInTheDocument()
  expect(screen.getByText('Rice and Pulses')).toBeInTheDocument()
  expect(await screen.findByText('Fixture State Scheme')).toBeInTheDocument()
  expect(await screen.findByText('Private Bookmark')).toBeInTheDocument()
  expect(panel('Government Schemes Advisor').getAllByText('Opening unverified')).toHaveLength(2)
  expect(panel('Government Schemes Advisor').getByText(/Catalog information only/)).toBeInTheDocument()
  const market = panel('Market Intelligence')
  expect(await market.findByRole('heading', { name: 'Mandi reports for Bihar' })).toBeVisible()
  const displayedReports = within(await market.findByRole('list')).getAllByRole('listitem')
  expect(displayedReports[0]).toHaveTextContent('Rice')
  expect(displayedReports[0]).toHaveTextContent('INR / quintal')
  expect(displayedReports[1]).toHaveTextContent('Price unit unverified')
  expect(displayedReports[1]).not.toHaveTextContent('quintal')
  expect(await market.findByText('Fixture Mandi · Fixture District · Bihar')).toBeInTheDocument()
  expect(market.getByText('Price unit unverified')).toBeInTheDocument()
  expect(market.getByText(/Showing earlier cached reports/)).toBeInTheDocument()
  expect(market.getByText('13 Dec 2026')).toHaveAttribute('datetime', '2026-12-13')
  expect(market.getByText('INR / quintal')).toBeInTheDocument()
  const [latest] = requestsFor(fetch, '/market/prices/latest')
  expect(Object.fromEntries(new URL(latest.url).searchParams)).toEqual({ state: 'Bihar', limit: '6', offset: '0', sort: 'newest' })
  const [catalog] = requestsFor(fetch, '/schemes/catalog')
  expect(Object.fromEntries(new URL(catalog.url).searchParams)).toEqual({ scope: 'state', state: 'BR', limit: '2', offset: '0' })
  expect(requestsFor(fetch, '/farm')).toHaveLength(1)
  expect(requestsFor(fetch, '/market/prices/latest')).toHaveLength(1)
  expect(requestsFor(fetch, '/schemes/saved')).toHaveLength(1)
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(0)
  expect(requestsFor(fetch, '/crop/suitability')).toHaveLength(0)
  const crop = panel('Crop Intelligence')
  expect(crop.getByText('From your saved farm profile')).toBeVisible()
  expect(crop.getByText('Bihar')).toBeVisible()
  expect(crop.getByText('Kharif')).toBeVisible()
  expect(crop.getByRole('link', { name: 'Soil health analysis' })).toHaveAttribute('href', '/crop#crop-soil-title')
  expect(crop.getByRole('link', { name: 'Compare crops' })).toHaveAttribute('href', '/crop#crop-compare-heading')

  fireEvent.click(panel('Government Schemes Advisor').getByRole('link', { name: 'Saved schemes' }))
  expect(screen.getByRole('heading', { name: '/schemes#saved-schemes' })).toBeInTheDocument()
})

test('the unassessed Crop card offers an assessment entry without requesting or assuming field evidence', async () => {
  const fetch = api((_, url) => url.pathname.endsWith('/farm') ? jsonResponse(incomplete) : undefined)
  render(view(owner('incomplete-crop-preview')))
  const crop = panel('Crop Intelligence')
  expect(await crop.findByText('From your saved farm profile')).toBeVisible()
  expect(crop.getAllByText('Unknown or unspecified')).toHaveLength(3)
  expect(requestsFor(fetch, '/farm')).toHaveLength(1)
  expect(requestsFor(fetch, '/crop/suitability')).toHaveLength(0)
  fireEvent.click(crop.getByRole('link', { name: 'Assess field suitability' }))
  expect(screen.getByRole('heading', { name: 'Field conditions' })).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('')
  expect(requestsFor(fetch, '/crop/suitability')).toHaveLength(0)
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
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Crop Intelligence sections' })).getByRole('link', { name: 'Compare crops' }))
  expect(screen.getByRole('region', { name: 'Ranked crop matches' })).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Compare crops' })).getByRole('checkbox', { name: 'Wheat' })).toBeEnabled()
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
  expect(screen.getByRole('link', { name: 'Enter or complete field conditions' })).toHaveAttribute('href', '/crop#crop-fields')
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
  render(view(owner('home'), true))
  const schemes = panel('Government Schemes Advisor')
  expect(await schemes.findByText('Central Scheme One')).toHaveAttribute('href', 'https://example.gov.in/program')
  expect(schemes.getByRole('heading', { name: 'State schemes for Uttar Pradesh' })).toBeInTheDocument()
  expect(schemes.getByText(/no dedicated state entries/)).toBeInTheDocument()
  expect(schemes.getByRole('heading', { name: 'Central schemes' })).toBeInTheDocument()
  expect(schemes.getByText('Central Scheme Two')).toBeInTheDocument()
  expect(schemes.queryByText(/Awaiting Review|Notified Elsewhere|Central Scheme Three/)).not.toBeInTheDocument()
  expect(schemes.getAllByText('Opening unverified').length).toBeGreaterThanOrEqual(2)
  const stamped = ['Central Scheme One', 'Central Scheme Two'].map((name) =>
    within(schemes.getByRole('link', { name }).closest('li')!).getByText('Verified on 15 Dec 2026'))
  expect(stamped).toHaveLength(2)
  const queries = requestsFor(fetch, '/schemes/catalog').map(({ url }) => new URL(url).searchParams)
  expect(queries.map((params) => [params.get('scope'), params.get('state'), params.get('limit')])).toEqual([
    ['state', 'UP', '2'], ['central', null, '10'],
  ])
  expect(requestsFor(fetch, '/schemes/recommendations')).toHaveLength(0)
  fireEvent.click(schemes.getByRole('link', { name: 'Browse state schemes' }))
  expect(screen.getByRole('heading', { name: '/schemes#scheme-directory' })).toBeVisible()
  expect(screen.getByTestId('fixture-route-state')).toHaveTextContent('"schemesState":"UP"')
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
  const firstForecast = deferred<Response>()
  let attempts = 0
  const fetch = api((_, url) => url.pathname.endsWith('/weather/forecast') && attempts++ === 0 ? firstForecast.promise : undefined)
  render(view(owner('weather')))
  const weather = panel('AgriWeather Intelligence')
  const select = await weather.findByRole('button', { name: 'Use saved farm location' })
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(0)
  fireEvent.click(select)
  expect(await weather.findByText(/Loading forecast for Demo Village/)).toBeVisible()
  expect(await weather.findByText('Check the fixture conditions before planning.')).toBeInTheDocument()
  expect(await screen.findByText('Fixture State Scheme')).toBeInTheDocument()
  await act(async () => firstForecast.resolve(jsonResponse(errorEnvelope('BAD_GATEWAY'), { status: 502 })))
  expect(await weather.findByText('Weather forecast unavailable')).toBeInTheDocument()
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
  expect(within(await screen.findByRole('region', { name: 'Last retrieved conditions' })).getByText('Selected coordinates')).toBeVisible()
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
  const picker = weather.getByRole('button', { name: 'Change location' })
  await user.click(picker)
  expect(picker).toHaveAttribute('aria-expanded', 'true')
  expect(weather.queryByRole('button', { name: 'Change location' })).not.toBeInTheDocument()
  await user.click(await weather.findByRole('button', { name: 'Use my location' }))
  await user.click(weather.getByRole('button', { name: 'Use coordinates only' }))
  expect(locate).toHaveBeenCalledOnce()
  await user.click(weather.getByRole('button', { name: 'Clear forecast location' }))
  await act(async () => locate.mock.calls[0][0]({ coords: { latitude: 28.6, longitude: 77.2 } } as GeolocationPosition))
  expect(weather.getByText('Choose a location to see the forecast and irrigation guidance.')).toBeVisible()
  expect(picker).toHaveFocus()
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(1)
})

test('partial forecasts label real zero and missing values and keep irrigation limitations visible', async () => {
  const coordinates = { latitude: 25.59, longitude: 85.13 }
  const result = forecastFixture(coordinates, null)
  result.current.weather_code = null
  result.daily[0].precipitation_total_mm = 0
  result.daily[1].precipitation_total_mm = null
  api((_, url) => url.pathname.endsWith('/weather/forecast') ? jsonResponse(result) : undefined)
  const user = userEvent.setup()
  render(view(owner('partial-weather')))
  const weather = panel('AgriWeather Intelligence')
  await user.click(await weather.findByRole('button', { name: 'Use saved farm location' }))
  const forecast = within(weather.getByRole('region', { name: 'Weather forecast' }))
  expect(await forecast.findByText('Conditions unavailable')).toBeVisible()
  expect(await forecast.findByText('Forecast data has expired')).toBeVisible()
  expect(forecast.getByRole('link', { name: 'Open-Meteo' })).toHaveAttribute('href', 'https://open-meteo.com/')
  expect(forecast.getByText(/Cached · 32s old at request/)).toBeVisible()
  const days = within(forecast.getByRole('list', { name: 'Three-day forecast summary' })).getAllByRole('listitem')
  expect(days).toHaveLength(3)
  expect(days[0]).toHaveTextContent('Low22 °CHigh32 °CPrecipitation0 mm')
  expect(days[1]).toHaveTextContent('PrecipitationUnavailable')
  const irrigation = within(weather.getByRole('region', { name: 'Irrigation' }))
  expect(await irrigation.findByText('Check field moisture before making a decision.')).toBeVisible()
  expect(irrigation.getByText('The synthetic forecast reaches the rainfall screen.')).not.toBeVisible()
  await user.click(irrigation.getByText('Why this advice?'))
  expect(irrigation.getByRole('link', { name: 'Fixture guidance source' })).toBeVisible()
})

test('fresh weather and irrigation readings survive navigation, theme and language changes', async () => {
  const coordinates = { latitude: 25.59, longitude: 85.13 }
  const result = forecastFixture(coordinates)
  result.cache.expires_at = new Date(Date.now() + 120_000).toISOString()
  const fetch = api((_, url) => url.pathname.endsWith('/weather/forecast') ? jsonResponse(result) : undefined)
  const user = userEvent.setup()
  render(view(owner('fresh-weather')))
  const weather = panel('AgriWeather Intelligence')
  await user.click(await weather.findByRole('button', { name: 'Use saved farm location' }))
  expect(await weather.findByText('31 °C')).toBeVisible()
  expect(await weather.findByText('Check field moisture before making a decision.')).toBeVisible()
  await user.click(weather.getByRole('link', { name: 'AgriWeather Intelligence' }))
  expect(await screen.findByRole('region', { name: 'Current conditions' })).toBeVisible()
  expect(await screen.findByRole('list', { name: 'Activity advisories' })).toBeVisible()
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(await panel('AgriWeather Intelligence').findByText('31 °C')).toBeVisible()
  await act(async () => { await i18n.changeLanguage('hi') })
  expect(await screen.findByRole('list', { name: 'तीन दिनों के पूर्वानुमान का सार' })).toBeVisible()
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(1)
  expect(requestsFor(fetch, '/weather/advisories')).toHaveLength(1)
  expect(JSON.parse(sessionStorage.getItem(weatherLocationSessionKey)!)).toEqual({
    owner: 'fresh-weather', choice: { kind: 'farm' },
  })
})

test('Crop reuses explicitly chosen fresh farm weather without changing the tab selection', async () => {
  const result = forecastFixture(farm.coordinates!)
  result.cache.expires_at = new Date(Date.now() + 120_000).toISOString()
  const fetch = api((_, url) => url.pathname.endsWith('/weather/forecast') ? jsonResponse(result) : undefined)
  const user = userEvent.setup()
  render(view(owner('crop-share-weather')))
  const dashboardWeather = panel('AgriWeather Intelligence')
  await user.click(await dashboardWeather.findByRole('button', { name: 'Use saved farm location' }))
  expect(await dashboardWeather.findByText('31 °C')).toBeVisible()
  await user.click(panel('Crop Intelligence').getByRole('link', { name: 'Crop Intelligence' }))
  await user.click(screen.getByRole('button', { name: 'Use saved farm details' }))
  await screen.findByText('Saved farm profile loaded.')
  await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'Punjab')
  const cropWeather = within(screen.getByRole('region', { name: 'Weather context' }))
  await user.click(cropWeather.getByRole('button', { name: 'Use current weather' }))
  expect(cropWeather.queryByText('31 °C')).not.toBeInTheDocument()
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(1)
  await user.click(cropWeather.getByRole('button', { name: 'Use saved farm location' }))
  expect(await cropWeather.findByText('31 °C')).toBeVisible()
  expect(cropWeather.getByText('Forecast is for a different state')).toBeVisible()
  await user.click(cropWeather.getByRole('button', { name: 'Clear weather context' }))
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(await panel('AgriWeather Intelligence').findByText('31 °C')).toBeVisible()
  expect(requestsFor(fetch, '/weather/forecast')).toHaveLength(1)
  expect(requestsFor(fetch, '/crop/suitability')).toHaveLength(0)
  expect(JSON.parse(sessionStorage.getItem(weatherLocationSessionKey)!)).toEqual({
    owner: 'crop-share-weather', choice: { kind: 'farm' },
  })
})

test('Dashboard farm context deduplicates structured places and preserves the entered farm name', async () => {
  api((_, url) => url.pathname.endsWith('/farm') ? jsonResponse({
    ...farm, farm_name: 'Greenfield Farm', locality: 'Demo Village', district: 'demo  village', state: 'Bihar',
  }) : undefined)
  render(view(owner('geography')))
  const name = await screen.findByText('Greenfield Farm', { selector: 'strong' })
  expect(name.parentElement).toHaveTextContent(/^Greenfield Farm · Demo Village, Bihar$/)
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
