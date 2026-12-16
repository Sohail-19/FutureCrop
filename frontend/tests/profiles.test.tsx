// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, expect, test } from 'vitest'
import type { FarmInput, FarmProfile, FarmerInput } from '../src/api/profiles'
import { RequireAuth } from '../src/auth/RequireAuth'
import { AuthContext } from '../src/auth/useAuth'
import type { AuthState, AuthUser } from '../src/auth/useAuth'
import { ThemeToggle } from '../src/components/ui/ThemeToggle'
import { FarmProfilePage } from '../src/pages/profiles/FarmProfilePage'
import { FarmerProfilePage } from '../src/pages/profiles/FarmerProfilePage'
import { WeatherLocationProvider } from '../src/pages/weather/WeatherLocationProvider'
import { weatherLocationSessionKey } from '../src/pages/weather/weatherLocationSession'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { deferred, errorEnvelope, jsonResponse, mockFetch, sentinel } from './fixtures/api'
import { deviceCoordinates, mockDeviceCoordinates, reverseLocationFixture } from './fixtures/deviceLocation'
import { exampleLocations } from './fixtures/weather'

const owner = { uid: 'owner-fixture', getIdToken: async () => 'fixture.owner.token' }
const other = { uid: 'other-fixture', getIdToken: async () => 'fixture.other.token' }
const session = {
  observe: () => () => {}, register: async () => {}, login: async () => {}, resetPassword: async () => {}, logout: async () => {},
}
const timestamps = { created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:01Z' }
const sampleFarm: FarmProfile = {
  ...timestamps,
  farm_name: 'Private fixture farm', area: 2, area_unit: 'acre', area_hectares: 0.80937128448,
  coordinates: null, state: null, district: null, locality: null, soil_type: 'alluvial',
  soil_measurements: { nitrogen_mg_kg: 0, phosphorus_mg_kg: null, potassium_mg_kg: null, ph: 7 },
  irrigation_method: null, current_crops: ['Rice'], growing_season: null,
}

function mount(path: string, user: AuthUser | null = owner) {
  function element(current: AuthUser | null) {
    const auth: AuthState = { status: 'ready', user: current, session }
    return <ThemeProvider><AuthContext value={auth}><WeatherLocationProvider>
      <ThemeToggle />
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/profile" element={<FarmerProfilePage />} />
            <Route path="/farm-profile" element={<FarmProfilePage />} />
          </Route>
          <Route path="/login" element={<h1>Sign-in fixture</h1>} />
        </Routes>
      </MemoryRouter>
    </WeatherLocationProvider></AuthContext></ThemeProvider>
  }
  const rendered = render(element(user))
  return { switchUser: (next: AuthUser | null) => rendered.rerender(element(next)) }
}

beforeEach(() => sessionStorage.clear())

test('farmer profile creates, edits, and cancels using explicit authentication', async () => {
  const user = userEvent.setup()
  const drafts: FarmerInput[] = []
  let loads = 0
  const fetch = mockFetch(async (request) => {
    expect(new URL(request.url).pathname).toBe('/preview/api/v1/profile')
    expect(request.headers.get('Authorization')).toBe('Bearer fixture.owner.token')
    if (request.method === 'GET') {
      loads += 1
      return jsonResponse(null)
    }
    expect(request.method).toBe('PUT')
    const body = await request.json()
    expect(body).not.toHaveProperty('uid')
    expect(body).not.toHaveProperty('email')
    drafts.push(body)
    return jsonResponse({ ...body, ...timestamps })
  })
  mount('/profile')
  await user.click(await screen.findByRole('button', { name: 'Create farmer profile' }))
  await user.click(screen.getByRole('button', { name: 'Save profile' }))
  expect(fetch).toHaveBeenCalledOnce()
  await user.type(screen.getByRole('textbox', { name: 'Full name' }), 'Fixture name')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Preferred language' }), 'hi')
  await user.type(screen.getByRole('spinbutton', { name: /years farming/i }), '0')
  await user.click(screen.getByRole('button', { name: 'Save profile' }))
  expect(await screen.findByText('Farmer profile saved.')).toBeVisible()
  expect(drafts).toEqual([{
    full_name: 'Fixture name', preferred_language: 'hi', years_farming: 0, phone: null, state: null, district: null,
  }])
  expect(screen.getByText('Hindi')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Edit farmer profile' }))
  const name = screen.getByRole('textbox', { name: 'Full name' })
  expect(name).toHaveValue('Fixture name')
  await user.clear(name)
  await user.type(name, 'Discarded edit')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByText('Fixture name')).toBeVisible()
  expect(loads).toBe(1)
  expect(drafts).toHaveLength(1)
})

test('farm location search, native validation, measurements, and theme preserve the draft', async () => {
  const user = userEvent.setup()
  let saved: FarmInput | undefined
  mockFetch(async (request) => {
    const { pathname } = new URL(request.url)
    if (pathname.endsWith('/locations')) {
      expect(request.headers.has('Authorization')).toBe(false)
      return jsonResponse(exampleLocations)
    }
    expect(request.headers.get('Authorization')).toBe('Bearer fixture.owner.token')
    if (request.method === 'GET') return jsonResponse(null)
    saved = await request.json() as FarmInput
    return jsonResponse({ ...saved, ...timestamps, area_hectares: 0.80937128448 })
  })
  mount('/farm-profile')
  await user.click(await screen.findByRole('button', { name: 'Create farm profile' }))
  await user.type(screen.getByRole('searchbox', { name: /search indian places/i }), 'Example')
  await user.click(await screen.findByRole('button', { name: /Example Town, Example District, Bihar, India/ }))
  expect(screen.getByRole('textbox', { name: /state/i })).toHaveValue('Bihar')
  expect(screen.getByRole('textbox', { name: /district/i })).toHaveValue('Example District')
  const farmName = screen.getByRole('textbox', { name: 'Farm name' })
  await user.type(farmName, 'Fixture field')
  const area = screen.getByRole('spinbutton', { name: 'Land area' })
  await user.type(area, '0')
  await user.click(screen.getByRole('button', { name: 'Save profile' }))
  expect(screen.getByText('Enter a land area greater than zero.')).toBeVisible()
  expect(area).toHaveFocus()
  expect(saved).toBeUndefined()
  await user.clear(area)
  await user.type(area, '2')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Area unit' }), 'acre')
  await user.type(screen.getByRole('spinbutton', { name: 'Nitrogen (mg/kg)' }), '0')
  await user.type(screen.getByRole('textbox', { name: /current crops/i }), 'Rice, Pulses')
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  expect(farmName).toHaveValue('Fixture field')
  expect(area).toHaveValue(2)
  await user.click(screen.getByRole('button', { name: 'Save profile' }))
  expect(await screen.findByText('Farm profile saved.')).toBeVisible()
  expect(saved).toMatchObject({
    coordinates: { latitude: 25.59, longitude: 85.13 }, state: 'Bihar', district: 'Example District',
    area: 2, area_unit: 'acre', current_crops: ['Rice', 'Pulses'],
    soil_measurements: { nitrogen_mg_kg: 0, phosphorus_mg_kg: null, potassium_mg_kg: null, ph: null },
  })
})

test('failed loading and saving use safe errors and preserve editable data', async () => {
  const user = userEvent.setup()
  let calls = 0
  mockFetch(async () => {
    calls += 1
    return calls === 2 ? jsonResponse(sampleFarm) : jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 })
  })
  mount('/farm-profile')
  expect(await screen.findByText('Farm profile unavailable')).toBeVisible()
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Retry profile' }))
  await user.click(await screen.findByRole('button', { name: 'Edit farm profile' }))
  const name = screen.getByRole('textbox', { name: 'Farm name' })
  await user.clear(name)
  await user.type(name, 'Retain this draft')
  await user.click(screen.getByRole('button', { name: 'Save profile' }))
  expect(await screen.findByText('Profile change could not be confirmed')).toBeVisible()
  expect(name).toHaveValue('Retain this draft')
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
})

test.each([
  { city: 'Fixture city', district: 'Fixture district', source: 'coordinates' },
  { city: 'Fixture city', district: '', source: undefined },
  { city: '', district: '', source: 'reverseGeocoding' },
])('farm GPS populates available fields and keeps edits and the original coordinates', async ({ city, district, source }) => {
  const user = userEvent.setup()
  mockDeviceCoordinates()
  let saved: FarmInput | undefined
  mockFetch(async (request) => {
    if (request.url.startsWith('https://api.bigdatacloud.net/')) {
      expect(request.credentials).toBe('omit')
      expect(request.headers.has('Authorization')).toBe(false)
      return jsonResponse({ lookupSource: source, city, countryCode: 'IN', principalSubdivisionCode: 'IN-BR', localityInfo: {
        administrative: [
          { name: 'Bihar', isoCode: 'IN-BR', adminLevel: 4 },
          { name: 'Fixture sub-district', adminLevel: 6 },
          ...(district ? reverseLocationFixture.localityInfo.administrative : []),
        ],
      } })
    }
    expect(request.headers.get('Authorization')).toBe('Bearer fixture.owner.token')
    if (request.method === 'GET') return jsonResponse({ ...sampleFarm, district: 'Previous district' })
    saved = await request.json() as FarmInput
    return jsonResponse({ ...saved, ...timestamps, area_hectares: 0.80937128448 })
  })
  mount('/farm-profile')
  await user.click(await screen.findByRole('button', { name: 'Edit farm profile' }))
  await user.click(screen.getByRole('button', { name: 'Use my location' }))
  await user.click(screen.getByRole('button', { name: /share device location/i }))
  const localityInput = screen.getByRole('textbox', { name: /locality/i })
  expect(localityInput).toHaveValue(city)
  expect(screen.getByRole('textbox', { name: /state/i })).toHaveValue('Bihar')
  expect(screen.getByRole('textbox', { name: /district/i })).toHaveValue(district)
  await user.clear(localityInput)
  await user.type(localityInput, 'Edited locality')
  await user.click(screen.getByRole('button', { name: 'Save profile' }))
  expect(await screen.findByText('Farm profile saved.')).toBeVisible()
  expect(saved).toMatchObject({ coordinates: deviceCoordinates, locality: 'Edited locality', state: 'Bihar', district: district || null })
})

test('switching accounts aborts a farm GPS lookup and rejects its late result', async () => {
  const user = userEvent.setup()
  const lookup = deferred<Response>()
  mockDeviceCoordinates()
  const fetch = mockFetch(async (request) => request.url.startsWith('https://api.bigdatacloud.net/') ? lookup.promise : jsonResponse(null))
  const app = mount('/farm-profile')
  await user.click(await screen.findByRole('button', { name: 'Create farm profile' }))
  await user.click(screen.getByRole('button', { name: 'Use my location' }))
  await user.click(screen.getByRole('button', { name: /share device location/i }))
  const pending = fetch.mock.calls.find(([request]) => request.url.startsWith('https://api.bigdatacloud.net/'))?.[0]
  app.switchUser(other)
  expect(pending?.signal.aborted).toBe(true)
  await act(async () => lookup.resolve(jsonResponse(reverseLocationFixture)))
  await user.click(await screen.findByRole('button', { name: 'Create farm profile' }))
  expect(screen.getByRole('textbox', { name: /locality/i })).toHaveValue('')
  expect(screen.queryByText('Fixture village')).not.toBeInTheDocument()
})

test('delete requires confirmation and removes only the displayed farm', async () => {
  const user = userEvent.setup()
  const reference = JSON.stringify({ owner: owner.uid, choice: { kind: 'farm' } })
  sessionStorage.setItem(weatherLocationSessionKey, reference)
  const fetch = mockFetch(async (request) => {
    expect(request.headers.get('Authorization')).toBe('Bearer fixture.owner.token')
    return jsonResponse(request.method === 'DELETE' ? { deleted: true } : sampleFarm)
  })
  mount('/farm-profile')
  const deleteButton = await screen.findByRole('button', { name: 'Delete farm profile' })
  await user.click(deleteButton)
  expect(screen.getByRole('heading', { name: 'Delete farm profile?' })).toHaveFocus()
  expect(fetch).toHaveBeenCalledOnce()
  await user.click(screen.getByRole('button', { name: 'Keep farm profile' }))
  expect(screen.getByText(sampleFarm.farm_name)).toBeVisible()
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBe(reference)
  await user.click(screen.getByRole('button', { name: 'Delete farm profile' }))
  await user.click(screen.getByRole('button', { name: 'Confirm deletion' }))
  expect(await screen.findByText('Farm profile deleted.')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'No farm profile saved' })).toBeVisible()
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBeNull()
  expect(fetch.mock.calls.map(([request]) => request.method)).toEqual(['GET', 'DELETE'])
})

test('saving a farm after removing its coordinates clears its weather location reference', async () => {
  const user = userEvent.setup()
  const reference = JSON.stringify({ owner: owner.uid, choice: { kind: 'farm' } })
  sessionStorage.setItem(weatherLocationSessionKey, reference)
  const withLocation = { ...sampleFarm, locality: 'Profile village', coordinates: { latitude: 25, longitude: 80 } }
  const fetch = mockFetch(async (request) => {
    if (request.method === 'GET') return jsonResponse(withLocation)
    expect((await request.json()).coordinates).toBeNull()
    return jsonResponse({ ...withLocation, coordinates: null })
  })
  mount('/farm-profile')
  await user.click(await screen.findByRole('button', { name: 'Edit farm profile' }))
  await user.click(screen.getByRole('button', { name: 'Remove coordinates' }))
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBe(reference)
  await user.click(screen.getByRole('button', { name: /Save (?:farm|profile)/ }))
  expect(await screen.findByText('Farm profile saved.')).toBeVisible()
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBeNull()
  expect(fetch.mock.calls.map(([request]) => request.method)).toEqual(['GET', 'PUT'])
})

test('switching accounts cancels the previous read and discards its late data', async () => {
  const pending = deferred<Response>()
  const fetch = mockFetch((request) => request.headers.get('Authorization')?.includes('.owner.') ? pending.promise : Promise.resolve(jsonResponse(null)))
  const app = mount('/farm-profile')
  expect(screen.getByText('Loading farm profile…')).toBeVisible()
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  app.switchUser(other)
  expect(await screen.findByRole('heading', { name: 'No farm profile saved' })).toBeVisible()
  expect(fetch.mock.calls[0][0].signal.aborted).toBe(true)
  await act(async () => pending.resolve(jsonResponse(sampleFarm)))
  expect(screen.queryByText(sampleFarm.farm_name)).not.toBeInTheDocument()
})

test('signing out cancels a pending save and clears private edits', async () => {
  const user = userEvent.setup()
  const pending = deferred<Response>()
  const fetch = mockFetch((request) => request.method === 'PUT' ? pending.promise : Promise.resolve(jsonResponse(sampleFarm)))
  const app = mount('/farm-profile')
  await user.click(await screen.findByRole('button', { name: 'Edit farm profile' }))
  const form = screen.getByRole('form', { name: 'Farm profile details' })
  await user.type(within(form).getByRole('textbox', { name: 'Farm name' }), ' private edit')
  await user.click(screen.getByRole('button', { name: 'Save profile' }))
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  app.switchUser(null)
  expect(await screen.findByRole('heading', { name: 'Sign-in fixture' })).toBeVisible()
  expect(fetch.mock.calls[1][0].signal.aborted).toBe(true)
  await act(async () => pending.resolve(jsonResponse(sampleFarm)))
  expect(screen.queryByText(sampleFarm.farm_name)).not.toBeInTheDocument()
  expect(screen.queryByRole('form')).not.toBeInTheDocument()
})
