// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import type { AuthState } from '../src/auth/useAuth'
import { AuthContext } from '../src/auth/useAuth'
import { isFertilizerAdvice, isSoilHealth } from '../src/api/cropSoil'
import { isCropCatalog, isCropModelStatus, isSuitability } from '../src/api/crop'
import { LanguageToggle } from '../src/components/ui/LanguageToggle'
import { ThemeToggle } from '../src/components/ui/ThemeToggle'
import { i18n } from '../src/i18n'
import { moduleNavigation } from '../src/navigation/modules'
import { CropPage } from '../src/pages/crop/CropPage'
import { WeatherLocationProvider } from '../src/pages/weather/WeatherLocationProvider'
import { weatherLocationSessionKey } from '../src/pages/weather/weatherLocationSession'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules, sentinel } from './fixtures/api'
import { forecastFixture } from './fixtures/weather'
import { sampleFarm } from './fixtures/profiles'
import { cropCatalogFixture, cropModelFixture, haryanaAssessmentFixture, punjabAssessmentFixture, suitabilityFixture } from './fixtures/crop'

const crop = moduleNavigation.find((module) => module.id === 'crop')!

function page(auth: AuthState = { status: 'unconfigured' }) {
  return (<ThemeProvider><LanguageToggle /><ThemeToggle /><MemoryRouter><AuthContext.Provider value={auth}>
    <WeatherLocationProvider><CropPage module={crop} /></WeatherLocationProvider>
  </AuthContext.Provider></MemoryRouter></ThemeProvider>)
}

function renderPage(auth?: AuthState) { return render(page(auth)) }

function services(assess: (request: Request) => Promise<Response> = async () => jsonResponse(suitabilityFixture()),
  extra?: (request: Request, path: string) => Promise<Response>) {
  return mockFetch(async (request) => {
    const path = new URL(request.url).pathname
    if (path.endsWith('/crop/catalog')) return jsonResponse(cropCatalogFixture)
    if (path.endsWith('/crop/model/status')) return jsonResponse(cropModelFixture)
    if (path.endsWith('/crop/status')) return jsonResponse(registryModules[0])
    if (path.endsWith('/crop/suitability')) return assess(request)
    if (extra) return extra(request, path)
    throw new Error('Unexpected test request: ' + path)
  })
}

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  await i18n.changeLanguage('en')
})

test('runtime contracts reject unsafe sources, inconsistent ranking and an eligible benchmark response', () => {
  const valid = suitabilityFixture()
  expect(isSuitability(valid)).toBe(true)
  expect(isSuitability({ ...valid, ranked_matches: [{ crop: 'wheat', score: 100 }] })).toBe(false)
  const inconsistent = structuredClone(valid)
  inconsistent.assessments[1].coverage.matched_weight = 3
  expect(isSuitability(inconsistent)).toBe(false)
  const catalog = structuredClone(cropCatalogFixture)
  expect(isCropCatalog(catalog)).toBe(true)
  catalog.crops[0].sources[0].url = 'https://unsafe:password@example.test'
  expect(isCropCatalog(catalog)).toBe(false)
  expect(isCropModelStatus(cropModelFixture)).toBe(true)
  expect(isCropModelStatus({ ...cropModelFixture, production_eligible: true })).toBe(false)
})

test('keeps the form blank, validates pH and submits only supplied readings', async () => {
  const user = userEvent.setup()
  const requests: unknown[] = []
  const fetch = services(async (request) => {
    expect(request.method).toBe('POST')
    expect(request.credentials).toBe('omit')
    expect(request.headers.get('Authorization')).toBeNull()
    requests.push(await request.json())
    return jsonResponse(suitabilityFixture())
  })
  renderPage()
  const state = await screen.findByRole('option', { name: 'Punjab' })
  const ph = screen.getByRole('textbox', { name: 'Laboratory soil pH' })
  expect(ph).toHaveValue('')
  await user.type(ph, '15')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  expect(ph).toHaveFocus()
  expect(ph).toHaveAttribute('aria-invalid', 'true')
  expect(requests).toHaveLength(0)
  await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), state)
  await user.clear(ph)
  await user.type(ph, '7.2')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  const ranked = await screen.findByRole('region', { name: 'Ranked crop matches' })
  expect(ranked).toHaveTextContent('66.7 / 100')
  expect(screen.getByRole('heading', { name: 'Suitability assessment' })).toHaveFocus()
  expect(ph).toHaveValue('7.2')
  expect(requests).toEqual([{ site: { location: { state: 'Punjab', source: 'manual' }, soil_ph: { value: 7.2, source: 'laboratory_test' } } }])
  await user.click(screen.getByText('Individual crop assessments'))
  const evidence = screen.getByText('Explain Wheat assessment').closest('details')!
  await user.click(within(evidence).getByText('Explain Wheat assessment'))
  expect(screen.getByText(/laboratory pH reference band 6.5–7.5/)).toBeVisible()
  expect(within(evidence).getByRole('link', { name: 'Agronomy fixture reference' })).toHaveAttribute('href', 'https://agriculture.example.test/reference')
  expect(screen.getByText('Production prediction unavailable')).toBeVisible()
  expect(fetch.mock.calls.every(([request]) => !request.url.endsWith('/crop/predict'))).toBe(true)
})

test('the Haryana submission shows loading, then focuses the valid partial result and explains the incompatible field evidence', async () => {
  const user = userEvent.setup()
  const pending = deferred<Response>()
  const inputs: unknown[] = []
  services(async (request) => { inputs.push(await request.json()); return pending.promise })
  renderPage()
  const heading = screen.getByRole('heading', { name: 'Suitability assessment' })
  const scroll = vi.fn()
  Object.defineProperty(heading, 'scrollIntoView', { value: scroll })
  await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), await screen.findByRole('option', { name: 'Haryana' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Growing season' }), 'rabi')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Planting month' }), '12')
  const ph = screen.getByRole('textbox', { name: 'Laboratory soil pH' })
  await user.type(ph, '6')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Soil type or texture' }), 'alluvial')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Field drainage' }), 'yes')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  expect(within(screen.getByRole('form', { name: 'Field conditions' })).getByRole('status')).toHaveTextContent('Checking crop suitability')
  expect(scroll).not.toHaveBeenCalled()
  await waitFor(() => expect(inputs).toEqual([{ site: {
    location: { state: 'Haryana', source: 'manual' }, season: { value: 'rabi', source: 'manual' },
    planting_month: { value: 12, source: 'manual' }, soil_ph: { value: 6, source: 'laboratory_test' },
    soil_type: { value: 'alluvial', source: 'manual' }, well_drained: { value: true, source: 'field_observation' },
  } }]))
  await act(async () => pending.resolve(jsonResponse(haryanaAssessmentFixture())))
  const result = within(screen.getByRole('region', { name: 'Suitability assessment' }))
  expect(heading).toHaveFocus()
  expect(scroll).toHaveBeenCalledWith({ block: 'start' })
  expect(result.getByText('No comparable ranking')).toBeVisible()
  expect(result.getByText('Assessed field')).toBeVisible()
  expect(result.getByText('Haryana', { selector: 'dd' })).toBeVisible()
  expect(result.getByText('Rabi', { selector: 'dd' })).toBeVisible()
  expect(result.getByText('December', { selector: 'dd' })).toBeVisible()
  expect(result.getByText(/reviewed Haryana mustard calendar lists October/, { selector: 'li' })).toBeVisible()
  expect(result.getByText(/mustard reference uses sandy loam/, { selector: 'li' })).toBeVisible()
  expect(result.getByRole<HTMLAnchorElement>('link', { name: 'Field conditions' }).hash).toBe('#crop-fields')
  expect(result.queryByRole('meter')).not.toBeInTheDocument()
  expect(ph).toHaveValue('6')
})

test('the supported Punjab inputs show the reviewed wheat result and retain the form', async () => {
  const user = userEvent.setup()
  const fetch = services(async () => jsonResponse(punjabAssessmentFixture()))
  renderPage()
  await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), await screen.findByRole('option', { name: 'Punjab' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Growing season' }), 'rabi')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Planting month' }), '11')
  await user.type(screen.getByRole('textbox', { name: 'Laboratory soil pH' }), '7')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Soil type or texture' }), 'loamy')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Field drainage' }), 'yes')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  const ranked = await screen.findByRole('region', { name: 'Ranked crop matches' })
  expect(ranked).toHaveTextContent('Wheat')
  expect(within(ranked).getByRole('meter')).toHaveAttribute('value', '100')
  expect(ranked).toHaveTextContent('4 of 4 weighted factors checked')
  expect(ranked).toHaveTextContent(/does not predict yield/)
  expect(ranked).toHaveTextContent(/Only one crop could be ranked/)
  expect(ranked).not.toHaveTextContent('Rank 1')
  expect(screen.getByRole('heading', { name: 'Suitability assessment' })).toHaveFocus()
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('Punjab')
  const request = fetch.mock.calls.map(([call]) => call).find(({ url }) => url.endsWith('/crop/suitability'))!
  expect(await request.json()).toMatchObject({ site: { location: { state: 'Punjab' }, season: { value: 'rabi' }, planting_month: { value: 11 },
    soil_ph: { value: 7 }, soil_type: { value: 'loamy' }, well_drained: { value: true } } })
})

test('keeps input, open evidence and existing results when language or theme changes', async () => {
  const user = userEvent.setup()
  const fetch = services()
  renderPage()
  const ph = screen.getByRole('textbox', { name: 'Laboratory soil pH' })
  await user.type(ph, '७.२')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  await user.click(await screen.findByText('Individual crop assessments'))
  const evidence = await screen.findByText('Explain Wheat assessment')
  await user.click(evidence)
  const requests = fetch.mock.calls.length
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await user.click(screen.getByRole('button', { name: 'हिंदी' }))
  expect(ph).toHaveValue('७.२')
  expect(document.documentElement).toHaveAttribute('lang', 'hi')
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  expect(evidence.parentElement).toHaveAttribute('open')
  expect(screen.getByText(/6.5–7.5 की संदर्भ सीमा/)).toBeVisible()
  expect(within(evidence.closest('details')!).getByRole('link', { name: 'Agronomy fixture reference' })).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(requests)
  await user.click(screen.getByRole('button', { name: 'रीसेट करें' }))
  expect(ph).toHaveValue('')
  expect(screen.queryByText('66.7 / 100')).not.toBeInTheDocument()
})

test.each(['missing', 'outside'] as const)('shows %s evidence with individual results and no rankings', async (mode) => {
  services(async () => jsonResponse(suitabilityFixture(mode)))
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: 'Assess suitability' }))
  expect(await screen.findByText('No comparable ranking')).toBeVisible()
  expect(screen.queryByRole('meter')).not.toBeInTheDocument()
  if (mode === 'outside') await userEvent.click(screen.getByText(/Crops outside the reviewed area/))
  const wheat = screen.getByRole('heading', { name: /^Wheat$/ }).closest('li')!
  expect(within(wheat).getByText(mode === 'missing' ? 'Insufficient information' : 'Outside reviewed area')).toBeVisible()
})

test('shows a safe API error, retries, and ignores a late result after the draft changes', async () => {
  const user = userEvent.setup()
  const slow = deferred<Response>()
  let old: Request | undefined
  let attempts = 0
  services(async (request) => {
    attempts += 1
    if (attempts === 1) return jsonResponse(errorEnvelope('INTERNAL_ERROR'), { status: 500 })
    if (attempts === 2) { old = request; return slow.promise }
    return jsonResponse(suitabilityFixture('missing'))
  })
  renderPage()
  const ph = screen.getByRole('textbox', { name: 'Laboratory soil pH' })
  await user.type(ph, '6')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  const retry = await screen.findByRole('button', { name: 'Retry assessment' })
  expect(screen.getByRole('heading', { name: 'Suitability assessment' })).toHaveFocus()
  expect(ph).toHaveValue('6')
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  await user.click(retry)
  await screen.findByRole('button', { name: 'Checking crop suitability…' })
  await user.clear(ph)
  await user.type(ph, '7')
  expect(old?.signal.aborted).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  await screen.findByText('No comparable ranking')
  await act(async () => slow.resolve(jsonResponse(suitabilityFixture())))
  expect(screen.getByText('No comparable ranking')).toBeVisible()
  expect(screen.queryByRole('meter')).not.toBeInTheDocument()
})

const source = [{ title: 'Synthetic soil test fixture', url: 'https://agriculture.example.test/soil' }]
const missing = {
  status: 'missing', reason: 'No value supplied.', value: null, source: null,
  unit: null, basis: null, method: null, reference_range: null,
}
const exampleSoil = {
  findings: ['ph', 'nitrogen', 'phosphorus', 'potassium', 'texture', 'drainage', 'electrical_conductivity', 'organic_carbon'].map((property) => ({
    property, ...(property === 'nitrogen' ? {
      status: 'unclassified', reason: 'Harmless untranslated fixture',
      translations: { reason: [{ key: 'soil_nutrient_unclassified', params: {} }] },
      value: 210, source: 'laboratory_test', unit: 'mg_kg', method: 'unknown', basis: 'unknown', reference_range: null,
    } : missing),
  })),
  next_steps: ['Local field review fixture'], sources: source,
}
const exampleFertilizer = {
  crop: 'maize', scope: 'Tamil Nadu', status: 'insufficient_information',
  guidance: ['Review plan fixture'], missing: ['Lab requirement fixture'], soil_evidence: [exampleSoil.findings[1]], sources: source,
}

test('checks soil and fertilizer contracts and preserves unknown measurements for review in Hindi', async () => {
  const user = userEvent.setup()
  expect(isSoilHealth(exampleSoil)).toBe(true)
  expect(isSoilHealth({ ...exampleSoil, findings: [...exampleSoil.findings.slice(0, -1), exampleSoil.findings[0]] })).toBe(false)
  expect(isFertilizerAdvice(exampleFertilizer)).toBe(true)
  expect(isFertilizerAdvice({ ...exampleFertilizer, sources: [{ title: 'unsafe', url: 'javascript:fixture' }] })).toBe(false)
  const submitted: unknown[] = []
  const fetch = services(undefined, async (request, path) => {
    expect(request.headers.get('Authorization')).toBeNull()
    submitted.push(await request.json())
    return jsonResponse(path.endsWith('/soil-health') ? exampleSoil : exampleFertilizer)
  })
  renderPage()
  const phMethod = screen.getByRole('combobox', { name: 'Laboratory pH method' })
  const boundedField = phMethod.closest('.max-w-md')
  expect(boundedField).not.toBe(phMethod)
  expect(boundedField).toContainElement(phMethod.parentElement)
  expect(phMethod.parentElement?.querySelector('svg')).toHaveClass('absolute', 'end-3')
  await user.click(screen.getByText('Laboratory soil readings (optional)'))
  const nitrogen = screen.getByRole('group', { name: 'Available nitrogen' })
  await user.type(within(nitrogen).getByRole('textbox'), '२१०')
  await user.selectOptions(within(nitrogen).getByRole('combobox', { name: 'Reported unit' }), 'mg_kg')
  await user.click(screen.getByRole('button', { name: 'Analyze soil properties' }))
  expect(await screen.findByText('210 mg/kg')).toBeVisible()
  expect(submitted[0]).toMatchObject({ nutrients: { nitrogen: {
    value: 210, method: 'unknown', basis: 'unknown', unit: 'mg_kg', source: 'laboratory_test',
  } } })
  await user.selectOptions(screen.getByRole('combobox', { name: 'Crop for fertilizer guidance' }), 'maize')
  await user.click(screen.getByRole('button', { name: 'Check fertilizer guidance' }))
  expect(await screen.findByText('Lab requirement fixture')).toBeVisible()
  const requests = fetch.mock.calls.length
  await user.click(screen.getByRole('button', { name: 'हिंदी' }))
  expect(screen.getAllByText(/मेल खाने वाली प्रयोगशाला विधि/).length).toBeGreaterThan(0)
  expect(within(nitrogen).getByRole('textbox')).toHaveValue('२१०')
  expect(fetch).toHaveBeenCalledTimes(requests)
})

test('submits optional EC and organic carbon with explicit methods and preserves unknown ratings', async () => {
  const user = userEvent.setup()
  const submitted: unknown[] = []
  const result = { ...exampleSoil, findings: exampleSoil.findings.map((item) =>
    item.property === 'electrical_conductivity' ? { ...item, status: 'unclassified', value: 1.2,
      unit: 'ds_m', source: 'laboratory_test', method: 'saturated_paste', reason: 'Fixture: local range required.' } : item) }
  expect(isSoilHealth(result)).toBe(true)
  expect(isSoilHealth({ ...result, findings: result.findings.slice(0, 6) })).toBe(true)
  expect(isSoilHealth({ ...result, findings: result.findings.slice(0, 7) })).toBe(false)
  services(undefined, async (request, path) => {
    expect(path).toMatch(/soil-health$/)
    submitted.push(await request.json())
    return jsonResponse(result)
  })
  renderPage()
  await user.click(screen.getByText('Laboratory soil readings (optional)'))
  const ec = screen.getByRole('group', { name: 'Electrical conductivity (EC)' })
  await user.type(within(ec).getByRole('textbox'), '1.2')
  await user.selectOptions(within(ec).getByRole('combobox', { name: 'Reported unit' }), 'ds_m')
  await user.selectOptions(within(ec).getByRole('combobox', { name: 'Extraction method' }), 'saturated_paste')
  await user.click(screen.getByRole('button', { name: 'Analyze soil properties' }))
  expect(await screen.findByText('1.2 dS/m')).toBeVisible()
  expect(screen.getByText('Fixture: local range required.')).toBeVisible()
  expect(submitted[0]).toMatchObject({
    electrical_conductivity: { value: 1.2, unit: 'ds_m', method: 'saturated_paste', source: 'laboratory_test' },
    organic_carbon: null,
  })
})

test('loads weather on selection and shows attribution and expiry without sending forecast readings to suitability', async () => {
  const user = userEvent.setup()
  const bodies: unknown[] = []
  let attempt = 0
  const fetch = services(async (request) => {
    bodies.push(await request.json())
    return jsonResponse(suitabilityFixture())
  }, async (request, path) => {
    expect(path).toBe('/preview/api/v1/weather/forecast')
    const query = new URL(request.url).searchParams
    expect([query.get('latitude'), query.get('longitude')]).toEqual(['25.59', '85.13'])
    const forecast = forecastFixture({ latitude: 25.59, longitude: 85.13 }, null)
    if (++attempt === 1) forecast.cache.expires_at = new Date(Date.now() + 300_000).toISOString()
    return jsonResponse(forecast)
  })
  renderPage()
  await user.click(screen.getByRole('button', { name: 'Use current weather' }))
  expect(attempt).toBe(0)
  await user.click(screen.getByText('Enter coordinates manually'))
  await user.type(screen.getByRole('textbox', { name: 'Latitude' }), '25.59')
  await user.type(screen.getByRole('textbox', { name: 'Longitude' }), '85.13')
  await user.click(screen.getByRole('button', { name: 'Use coordinates' }))
  const weather = screen.getByRole('region', { name: 'Weather context' })
  expect(await within(weather).findByRole('link', { name: 'Open-Meteo' })).toHaveAttribute('href', 'https://open-meteo.com/')
  expect(within(weather).getByText(/cannot be matched from the available details/)).toBeVisible()
  expect(within(weather).getByText(/cannot establish seasonal rainfall/)).toBeVisible()
  expect(within(weather).getByText('64%')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  await screen.findByRole('region', { name: 'Ranked crop matches' })
  expect(bodies).toEqual([{ site: {} }])
  await user.click(within(weather).getByRole('button', { name: 'Refresh forecast' }))
  expect(await within(weather).findByText('Forecast expired')).toBeVisible()
  expect(within(weather).queryByRole('button', { name: 'Check fertilizer weather timing' })).not.toBeInTheDocument()
  const requests = fetch.mock.calls.length
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await user.click(screen.getByRole('button', { name: 'हिंदी' }))
  expect(within(weather).getByText('पूर्वानुमान की अवधि समाप्त')).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(requests)
})

test('a restored tab weather selection is available in Crop only after an explicit choice', async () => {
  const coordinates = { latitude: 25.59, longitude: 85.13 }
  const entry = { owner: null, choice: { kind: 'manual', coordinates } }
  sessionStorage.setItem(weatherLocationSessionKey, JSON.stringify(entry))
  let forecasts = 0
  services(undefined, async (request, path) => {
    expect(path.endsWith('/weather/forecast')).toBe(true)
    expect(request.headers.get('Authorization')).toBeNull()
    forecasts += 1
    const forecast = forecastFixture(coordinates)
    forecast.cache.expires_at = new Date(Date.now() + 300_000).toISOString()
    return jsonResponse(forecast)
  })
  const user = userEvent.setup()
  renderPage()
  const weather = within(screen.getByRole('region', { name: 'Weather context' }))
  await user.click(weather.getByRole('button', { name: 'Use current weather' }))
  expect(forecasts).toBe(0)
  await user.click(weather.getByRole('button', { name: 'Use selected AgriWeather location' }))
  expect(await weather.findByText('31 °C')).toBeVisible()
  expect(forecasts).toBe(1)
  await user.click(weather.getByRole('button', { name: 'Clear weather context' }))
  expect(JSON.parse(sessionStorage.getItem(weatherLocationSessionKey)!)).toEqual(entry)
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('')
})

const session = {
  observe: () => () => undefined, register: vi.fn(), login: vi.fn(), resetPassword: vi.fn(), logout: vi.fn(),
}
const owner = (uid: string): AuthState => ({ status: 'ready', session, user: { uid, getIdToken: async () => uid + '.fixture.token' } })

test('loads farm details using a receiver-dependent Firebase token method', async () => {
  const firebaseUser = {
    uid: 'bound-user',
    tokenManager: { token: 'bound.user.token' },
    async getIdToken() { return this.tokenManager.token },
  }
  const fetch = services(undefined, async (request) => {
    expect(request.method).toBe('GET')
    expect(new URL(request.url).pathname).toBe('/preview/api/v1/farm')
    expect(request.headers.get('Authorization')).toBe('Bearer bound.user.token')
    return jsonResponse({ ...sampleFarm, state: ' उत्तर प्रदेश ', growing_season: 'rabi' })
  })
  const view = renderPage({ status: 'loading' })
  expect(screen.queryByRole('button', { name: 'Use saved farm details' })).not.toBeInTheDocument()
  expect(fetch.mock.calls.some(([request]) => request.url.endsWith('/farm'))).toBe(false)
  view.rerender(page({ status: 'ready', session, user: firebaseUser }))
  await userEvent.click(screen.getByRole('button', { name: 'Use saved farm details' }))
  expect(await screen.findByText('Saved farm profile loaded.')).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('Uttar Pradesh')
  expect(screen.getByRole('combobox', { name: 'Growing season' })).toHaveValue('rabi')
  expect(screen.getByRole('combobox', { name: 'Soil type or texture' })).toHaveValue('alluvial')
  expect(screen.getByRole('textbox', { name: 'Laboratory soil pH' })).toHaveValue('')
  expect(screen.getByRole('combobox', { name: 'Planting month' })).toHaveValue('')
  expect(screen.getByRole('combobox', { name: 'Field drainage' })).toHaveValue('')
})

test('reviews saved farm values, preserves manual overrides, and clears the private workspace on sign-out', async () => {
  const user = userEvent.setup()
  const bodies: unknown[] = []
  const farm = { ...sampleFarm, state: 'Tamil Nadu',
    soil_measurements: { ...sampleFarm.soil_measurements, ph: 6.9, nitrogen_mg_kg: 22 } }
  let calls = 0
  services(async (request) => {
    bodies.push(await request.json())
    return jsonResponse(suitabilityFixture())
  }, async (request, path) => {
    if (path.endsWith('/weather/forecast')) {
      expect(request.headers.get('Authorization')).toBeNull()
      expect(new URL(request.url).searchParams.get('latitude')).toBe(String(farm.coordinates?.latitude))
      const forecast = forecastFixture(farm.coordinates!)
      forecast.cache.expires_at = new Date(Date.now() + 300_000).toISOString()
      return jsonResponse(forecast)
    }
    expect(path).toBe('/preview/api/v1/farm')
    expect(request.method).toBe('GET')
    expect(request.headers.get('Authorization')).toBe('Bearer fixture-one.fixture.token')
    calls += 1
    return jsonResponse(farm)
  })
  const rendered = renderPage(owner('fixture-one'))
  const state = screen.getByRole('combobox', { name: /^State$/ })
  await screen.findByRole('option', { name: 'Punjab' })
  await user.selectOptions(state, 'Punjab')
  expect(calls).toBe(0)
  await user.click(screen.getByRole('button', { name: 'Use saved farm details' }))
  expect(await screen.findByText('Saved farm profile loaded.')).toBeVisible()
  expect(screen.getByText(/22 mg\/kg/)).toBeVisible()
  expect(state).toHaveValue('Punjab')
  await user.click(screen.getByRole('button', { name: 'Use current weather' }))
  await user.click(screen.getByRole('button', { name: 'Use saved farm location' }))
  expect(await screen.findByRole('link', { name: 'Open-Meteo' })).toBeVisible()
  const weather = within(screen.getByRole('region', { name: 'Weather context' }))
  expect(weather.getByText('Forecast is for a different state')).toBeVisible()
  expect(weather.getByText('The forecast is for Tamil Nadu and the field conditions are for Punjab.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  await screen.findByRole('region', { name: 'Ranked crop matches' })
  expect(bodies[0]).toMatchObject({ site: {
    location: { state: 'Punjab', source: 'manual' },
    soil_type: { value: 'alluvial', source: 'farm_profile' },
  } })
  expect(bodies[0]).not.toHaveProperty('site.soil_ph')
  await user.click(screen.getByRole('checkbox', { name: /saved pH came from a laboratory/ }))
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  await waitFor(() => expect(bodies).toHaveLength(2))
  expect(bodies[1]).toMatchObject({ site: { soil_ph: { laboratory_confirmed: true } } })
  rendered.rerender(page({ status: 'ready', session, user: null }))
  expect(screen.queryByText(/Demo Village/)).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Ranked crop matches' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Open-Meteo' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Assess suitability' })).toBeEnabled()
})

test('aborts a stale farm lookup on account change', async () => {
  const user = userEvent.setup()
  const pending = deferred<Response>()
  let initialRequest: Request | undefined
  services(undefined, async (request) => {
    if (request.headers.get('Authorization') === 'Bearer fixture-one.fixture.token') {
      initialRequest = request
      return pending.promise
    }
    return jsonResponse({ ...sampleFarm, locality: 'Second fixture farm', state: 'HR' })
  })
  const rendered = renderPage(owner('fixture-one'))
  await user.click(screen.getByRole('button', { name: 'Use saved farm details' }))
  await waitFor(() => expect(initialRequest).toBeDefined())
  rendered.rerender(page(owner('fixture-two')))
  expect(initialRequest?.signal.aborted).toBe(true)
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('')
  await user.click(screen.getByRole('button', { name: 'Use saved farm details' }))
  expect(await screen.findByText('Saved farm profile loaded.')).toBeVisible()
  await act(async () => pending.resolve(jsonResponse(sampleFarm)))
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('Haryana')
  expect(screen.queryByText(/Demo Village/)).not.toBeInTheDocument()
})

test.each([null, { ...sampleFarm, state: 'unknown fixture region', soil_type: null, growing_season: null }])(
  'leaves unsupported or missing farm fields unspecified', async (profile) => {
    const user = userEvent.setup()
    const requests: unknown[] = []
    services(async (request) => {
      requests.push(await request.json())
      return jsonResponse(suitabilityFixture())
    }, async () => jsonResponse(profile))
    renderPage(owner('incomplete'))
    await user.click(screen.getByRole('button', { name: 'Use saved farm details' }))
    expect(await screen.findByText(profile ? 'Saved farm profile loaded.' : 'There are no saved farm details for this account.')).toBeVisible()
    expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Growing season' })).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Soil type or texture' })).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
    await waitFor(() => expect(requests).toEqual([{ site: {} }]))
  },
)

test.each(['http', 'validation'] as const)('keeps manual values during loading and a failed farm %s response; retry imports once', async (failure) => {
  const user = userEvent.setup()
  const pending = deferred<Response>()
  let reads = 0
  services(undefined, async (request) => {
    expect(request.method).toBe('GET')
    expect(request.headers.get('Authorization')).toBe('Bearer retry.fixture.token')
    return reads++ === 0 ? pending.promise : jsonResponse(sampleFarm)
  })
  renderPage(owner('retry'))
  const ph = screen.getByRole('textbox', { name: 'Laboratory soil pH' })
  await user.type(ph, '6.1')
  await user.click(screen.getByRole('button', { name: 'Use saved farm details' }))
  expect(screen.getByText('Loading saved farm details…')).toBeVisible()
  await act(async () => pending.resolve(failure === 'http'
    ? jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 })
    : jsonResponse({ ...sampleFarm, growing_season: 'invalid' })))
  expect(await screen.findByText('Saved farm details could not be loaded')).toBeVisible()
  expect(screen.queryByText('Saved farm profile loaded.')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Remove saved details' })).not.toBeInTheDocument()
  expect(ph).toHaveValue('6.1')
  expect(screen.getByRole('combobox', { name: 'Soil type or texture' })).toHaveValue('')
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Saved farm profile loaded.')).toBeVisible()
  expect(ph).toHaveValue('6.1')
  expect(screen.getByRole('combobox', { name: 'Soil type or texture' })).toHaveValue('alluvial')
  expect(reads).toBe(2)
})

test('compares selected results and identifies an unsupported area with a maximum of three selections', async () => {
  const user = userEvent.setup()
  services()
  renderPage()
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  const region = screen.getByRole('region', { name: 'Compare crops' })
  const wheat = await within(region).findByRole('checkbox', { name: 'Wheat' })
  await user.click(wheat)
  await user.click(within(region).getByRole('checkbox', { name: 'Maize' }))
  expect(await within(region).findByRole('status')).toHaveTextContent(/outside the area covered/)
  expect(within(region).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Wheat', 'Maize'])
  expect(within(region).getByText('Score unavailable')).toBeVisible()
  expect(within(region).getAllByRole('meter')).toHaveLength(1)
  await user.click(within(region).getByRole('checkbox', { name: 'Potato' }))
  expect(within(region).getByRole('checkbox', { name: 'Rice' })).toBeDisabled()
  await user.click(wheat)
  expect(within(region).getByRole('checkbox', { name: 'Rice' })).toBeEnabled()
})

test('uses the current field inputs for soil and fertilizer independently and ignores stale results after an edit', async () => {
  const user = userEvent.setup()
  const delayed = deferred<Response>()
  const posted: { path: string; body: unknown; signal: AbortSignal }[] = []
  const fetch = services(undefined, async (request, path) => {
    posted.push({ path, body: await request.json(), signal: request.signal })
    return path.endsWith('/soil-health') ? delayed.promise : jsonResponse(exampleFertilizer)
  })
  renderPage()
  await screen.findByRole('option', { name: 'Tamil Nadu' })
  await user.selectOptions(screen.getByRole('combobox', { name: /^State$/ }), 'Tamil Nadu')
  const ph = screen.getByRole('textbox', { name: 'Laboratory soil pH' })
  await user.type(ph, '७.३')
  await user.click(screen.getByRole('button', { name: 'Analyze soil properties' }))
  await waitFor(() => expect(posted).toHaveLength(1))
  expect(posted[0].body).toMatchObject({ site: { location: { state: 'Tamil Nadu' }, soil_ph: { value: 7.3, source: 'laboratory_test' } } })
  await user.selectOptions(screen.getByRole('combobox', { name: 'Crop for fertilizer guidance' }), 'maize')
  await user.click(screen.getByRole('button', { name: 'Check fertilizer guidance' }))
  expect(await screen.findByText('Lab requirement fixture')).toBeVisible()
  expect(posted[1].body).toMatchObject({ crop: 'maize', site: { soil_ph: { value: 7.3 } } })
  await user.clear(ph)
  await user.type(ph, '15')
  expect(posted[0].signal.aborted).toBe(true)
  expect(screen.queryByText('Lab requirement fixture')).not.toBeInTheDocument()
  await act(async () => delayed.resolve(jsonResponse(exampleSoil)))
  expect(screen.queryByText('210 mg/kg')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Analyze soil properties' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Check fertilizer guidance' })).toBeDisabled()
  expect(fetch.mock.calls.some(([request]) => request.url.endsWith('/suitability'))).toBe(false)
})

test('removing and reviewing a saved farm requires choosing its weather location again', async () => {
  const user = userEvent.setup()
  let forecasts = 0
  const bodies: unknown[] = []
  services(async (request) => {
    bodies.push(await request.json())
    return jsonResponse(suitabilityFixture())
  }, async (request) => {
    if (request.url.endsWith('/farm')) {
      expect(request.method).toBe('GET')
      return jsonResponse(sampleFarm)
    }
    const forecast = forecastFixture(sampleFarm.coordinates!)
    forecast.cache.expires_at = new Date(Date.now() + 300_000).toISOString()
    forecasts += 1
    return jsonResponse(forecast)
  })
  renderPage(owner('fixture-one'))
  const apply = async () => {
    await user.click(screen.getByRole('button', { name: 'Use saved farm details' }))
    expect(await screen.findByText('Saved farm profile loaded.')).toBeVisible()
  }
  await apply()
  await user.click(screen.getByRole('button', { name: 'Use current weather' }))
  await user.click(screen.getByRole('button', { name: 'Use saved farm location' }))
  expect(await screen.findByRole('link', { name: 'Open-Meteo' })).toBeVisible()
  const soil = screen.getByRole('combobox', { name: 'Soil type or texture' })
  const season = screen.getByRole('combobox', { name: 'Growing season' })
  await user.selectOptions(soil, 'loamy')
  await user.selectOptions(season, '')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  await waitFor(() => expect(bodies).toEqual([{ site: {
    location: { state: 'Bihar', source: 'farm_profile' }, soil_type: { value: 'loamy', source: 'manual' },
  } }]))
  await user.click(screen.getByRole('button', { name: 'Remove saved details' }))
  expect(screen.queryByRole('link', { name: 'Open-Meteo' })).not.toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('')
  expect(season).toHaveValue('')
  expect(soil).toHaveValue('loamy')
  await apply()
  expect(forecasts).toBe(1)
  expect(screen.queryByRole('link', { name: 'Open-Meteo' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Use saved farm location' }))
  expect(await screen.findByRole('link', { name: 'Open-Meteo' })).toBeVisible()
  expect(forecasts).toBe(2)
})
