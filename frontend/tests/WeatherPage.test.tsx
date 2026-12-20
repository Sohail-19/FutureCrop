// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { AuthContext } from '../src/auth/useAuth'
import type { AuthState, AuthUser } from '../src/auth/useAuth'
import { ThemeToggle } from '../src/components/ui/ThemeToggle'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { moduleNavigation } from '../src/navigation/modules'
import { WeatherPage } from '../src/pages/weather/WeatherPage'
import { WeatherLocationProvider } from '../src/pages/weather/WeatherLocationProvider'
import { weatherLocationSessionKey } from '../src/pages/weather/weatherLocationSession'
import { reverseGeocodingTimeoutMs } from '../src/pages/weather/deviceLocation'
import { completeTotal, describeWeather, forecastTimes, formatDirection, formatMetric, formatProbability } from '../src/pages/weather/weatherFormatting'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules, sentinel } from './fixtures/api'
import { advisoryFixture } from './fixtures/advisories'
import { intelligenceFixture, intelligenceSelection } from './fixtures/intelligence'
import { deviceCoordinates, mockDeviceCoordinates, reverseLocationFixture } from './fixtures/deviceLocation'
import { sampleFarm } from './fixtures/profiles'
import { exampleLocations, forecastFixture, weatherDashboardFixture } from './fixtures/weather'

// jsdom has no layout. Real SVG sizing, keyboard tooltips and contrast are checked in Playwright.
vi.mock('recharts', async (importOriginal) => ({
  ...await importOriginal<typeof import('recharts')>(),
  ResponsiveContainer: () => null,
}))

const weather = moduleNavigation.find(({ id }) => id === 'weather')!
const searchName = 'Search Indian places or postal codes'

const session = {
  observe: () => () => {}, register: async () => {}, login: async () => {}, resetPassword: async () => {}, logout: async () => {},
}
const farmer = { uid: 'fixture-farmer', getIdToken: async () => 'fixture.farmer.token' }
const otherFarmer = { uid: 'fixture-other', getIdToken: async () => 'fixture.other.token' }

const ready = (user: AuthUser | null): AuthState => ({ status: 'ready', user, session })

function renderWeather(user: AuthUser | null = null, initial = ready(user)) {
  function element(auth: AuthState) {
    return <ThemeProvider>
      <ThemeToggle />
      <MemoryRouter initialEntries={['/weather']}>
        <AuthContext value={auth}>
          <WeatherLocationProvider><WeatherPage module={weather} /></WeatherLocationProvider>
        </AuthContext>
      </MemoryRouter>
    </ThemeProvider>
  }
  const result = render(element(initial))
  return { ...result, changeUser: (next: AuthUser | null) => result.rerender(element(ready(next))) }
}

beforeEach(() => sessionStorage.clear())

function mockWeather(override?: (request: Request, url: URL) => Promise<Response> | undefined) {
  return mockFetch(async (request) => {
    const url = new URL(request.url)
    if (url.pathname.endsWith('/weather/status')) return jsonResponse(registryModules[1])
    const response = override?.(request, url)
    if (response) return response
    if (url.pathname.endsWith('/weather/locations')) return jsonResponse(exampleLocations)
    const coordinates = { latitude: Number(url.searchParams.get('latitude')), longitude: Number(url.searchParams.get('longitude')) }
    if (url.pathname.endsWith('/weather/forecast')) {
      return jsonResponse(forecastFixture(coordinates))
    }
    if (url.pathname.endsWith('/weather/advisories')) return jsonResponse(advisoryFixture(coordinates))
    if (url.pathname.endsWith('/weather/intelligence')) return jsonResponse(intelligenceFixture(coordinates, intelligenceSelection(url)))
    throw new Error(`Unexpected test request: ${url.pathname}`)
  })
}

async function enterCoordinates(user: ReturnType<typeof userEvent.setup>, latitude: string, longitude: string) {
  await user.click(screen.getByText('Enter coordinates manually'))
  fireEvent.change(screen.getByRole('textbox', { name: 'Latitude' }), { target: { value: latitude } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Longitude' }), { target: { value: longitude } })
  await user.click(screen.getByRole('button', { name: 'Use coordinates' }))
}

test('the working route retains live planned metadata and waits for a selected location', async () => {
  const locate = vi.fn()
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition: locate } }))
  const requests = mockWeather()
  renderWeather()
  expect(await screen.findByText('Module information loaded.', { exact: true })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
  expect(requests).toHaveBeenCalledOnce()
  expect(locate).not.toHaveBeenCalled()
})

test('search is debounced, cancels a superseded query and ignores its late results', async () => {
  vi.useFakeTimers()
  const old = deferred<Response>()
  const requests = mockWeather((_request, url) => {
    if (url.searchParams.get('q') === 'Patna') return old.promise
  })
  renderWeather()
  await act(async () => {})
  const input = screen.getByRole('searchbox', { name: searchName })
  fireEvent.change(input, { target: { value: 'Pa' } })
  await act(async () => { await vi.advanceTimersByTimeAsync(200) })
  fireEvent.change(input, { target: { value: 'Patna' } })
  await act(async () => { await vi.advanceTimersByTimeAsync(399) })
  expect(requests).toHaveBeenCalledOnce()
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  const oldRequest = requests.mock.calls[1][0]
  expect(new URL(oldRequest.url).searchParams.get('q')).toBe('Patna')
  expect(screen.getByText('Searching locations…')).toBeVisible()
  fireEvent.change(input, { target: { value: '800001' } })
  expect(oldRequest.signal.aborted).toBe(true)
  await act(async () => { await vi.advanceTimersByTimeAsync(400) })
  await act(async () => { old.resolve(jsonResponse({ ...exampleLocations, results: [] })) })
  expect(screen.getByRole('list', { name: 'Location search results' })).toBeVisible()
  expect(requests.mock.calls.slice(1).map(([request]) => new URL(request.url).searchParams.get('q'))).toEqual(['Patna', '800001'])
})

test('keyboard selection of an ambiguous location loads and attributes the correct forecast', async () => {
  const user = userEvent.setup()
  const requests = mockWeather()
  renderWeather()
  await user.type(screen.getByRole('searchbox', { name: searchName }), 'Example Town')
  const result = await screen.findByRole('button', { name: 'Example Town, Second District, Uttar Pradesh, India' })
  expect(screen.getByRole('button', { name: 'Example Town, Example District, Bihar, India' })).toBeVisible()
  await user.tab()
  expect(screen.getByRole('button', { name: 'Example Town, Example District, Bihar, India' })).toHaveFocus()
  await user.tab()
  expect(result).toHaveFocus()
  await user.keyboard('{Enter}')
  const current = await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })
  expect(within(current).getByText('31 °C')).toBeVisible()
  expect(within(current).getByText('Partly cloudy · Day')).toBeVisible()
  expect(within(current).getByText('0 mm')).toBeVisible()
  expect(within(current).getAllByText('Unavailable')).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'GeoNames' })).toBeVisible()
  expect(screen.getByText('Cached · 32s old at request')).toBeVisible()
  const hourly = screen.getByRole('region', { name: 'Hourly forecast' })
  const disclosure = await within(hourly).findByText('View temperature data table')
  expect(disclosure.closest('details')).not.toHaveAttribute('open')
  await user.click(disclosure)
  expect(disclosure.closest('details')).toHaveAttribute('open')
  expect(within(hourly).getAllByRole('row')).toHaveLength(25)
  await user.click(within(hourly).getByRole('button', { name: '48 hours' }))
  expect(within(hourly).getAllByRole('row')).toHaveLength(49)
  expect(requests).toHaveBeenCalledTimes(5)
  expect(within(screen.getByRole('list', { name: 'Daily forecast entries' })).getAllByRole('listitem')).toHaveLength(7)
  const query = new URL(requests.mock.calls.find(([request]) => request.url.includes('/weather/forecast'))![0].url).searchParams
  expect(query.get('latitude')).toBe('26.81')
  expect(query.get('longitude')).toBe('82.72')
})

test('search exposes a safe rate-limit error and retries into the empty state after cooldown', async () => {
  vi.useFakeTimers()
  let searches = 0
  mockWeather(async (_request, url) => {
    if (url.pathname.endsWith('/weather/locations')) {
      return ++searches === 1 ? jsonResponse(errorEnvelope('RATE_LIMITED'), {
        status: 429, headers: { 'Retry-After': '5', 'X-Provider-Error': 'provider-rate-limit' },
      }) : jsonResponse({ ...exampleLocations, results: [] })
    }
    throw new Error('Weather should wait for a location.')
  })
  renderWeather()
  fireEvent.change(screen.getByRole('searchbox', { name: searchName }), { target: { value: 'Missing place' } })
  await act(async () => { await vi.advanceTimersByTimeAsync(400) })
  expect(screen.getByText('The external data provider has temporarily limited requests.')).toBeVisible()
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  const retry = screen.getByRole('button', { name: 'Retry search' })
  expect(retry).toBeDisabled()
  fireEvent.click(retry)
  expect(searches).toBe(1)
  await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
  expect(retry).toBeEnabled()
  expect(searches).toBe(1)
  await act(async () => { fireEvent.click(retry) })
  expect(screen.getByText(/No locations found/)).toBeVisible()
})

test('manual entry validates both fields and sends zero and negative values unchanged', async () => {
  const user = userEvent.setup()
  const requests = mockWeather()
  renderWeather()
  await enterCoordinates(user, '91', '1e2')
  expect(screen.getByText('Enter a latitude between −90 and 90.')).toBeVisible()
  expect(screen.getByText('Enter a longitude between −180 and 180.')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Latitude' })).toHaveFocus()
  expect(requests).toHaveBeenCalledOnce()
  fireEvent.change(screen.getByRole('textbox', { name: 'Latitude' }), { target: { value: '0' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Longitude' }), { target: { value: '-85.13' } })
  await user.click(screen.getByRole('button', { name: 'Use coordinates' }))
  expect(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Choose a location' })).getByText('Selected coordinates')).toHaveFocus()
  const query = new URL(requests.mock.calls.find(([request]) => request.url.includes('/weather/forecast'))![0].url).searchParams
  expect(query.get('latitude')).toBe('0')
  expect(query.get('longitude')).toBe('-85.13')
})

test('changing location cancels an older forecast, retries the new request and rejects stale data', async () => {
  const user = userEvent.setup()
  const old = deferred<Response>()
  const started: Request[] = []
  const requests = mockWeather((request, url) => {
    if (!url.pathname.endsWith('/forecast')) return undefined
    started.push(request)
    if (url.searchParams.get('latitude') === '10') return old.promise
    if (started.length === 2) return Promise.resolve(jsonResponse(errorEnvelope('BAD_GATEWAY'), { status: 502 }))
    return Promise.resolve(jsonResponse(forecastFixture({ latitude: 20, longitude: 80 }, null)))
  })
  renderWeather()
  await enterCoordinates(user, '10', '80')
  await waitFor(() => expect(started).toHaveLength(1))
  expect(screen.getByText(/Loading forecast for/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Change location' }))
  expect(screen.getByRole('searchbox', { name: searchName })).toHaveFocus()
  await enterCoordinates(user, '20', '80')
  expect(started[0].signal.aborted).toBe(true)
  expect(await screen.findByText('Weather forecast unavailable')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Retry forecast' }))
  const current = await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })
  await act(async () => { old.resolve(jsonResponse(forecastFixture({ latitude: 10, longitude: 80 }, 99))) })
  expect(within(current).getAllByText('Unavailable')).toHaveLength(3)
  expect(screen.queryByText('99 °C')).not.toBeInTheDocument()
  expect(requests).toHaveBeenCalledTimes(8)
})

test.each([
  [true, 1, /access was denied/], [true, 2, /position is unavailable/], [true, 3, /timed out/],
  [true, null, /does not support/], [false, 1, /requires a secure connection/],
])('device location failure keeps search and manual entry available (%s, %s)', async (secure, failure, message) => {
  const user = userEvent.setup()
  vi.stubGlobal('isSecureContext', secure)
  const locate = vi.fn((_success: PositionCallback, fail: PositionErrorCallback) => fail({ code: failure } as GeolocationPositionError))
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: failure ? { getCurrentPosition: locate } : undefined }))
  const requests = mockWeather()
  renderWeather()
  await user.click(screen.getByRole('button', { name: 'Use my location' }))
  if (secure && failure) await user.click(screen.getByRole('button', { name: /share device location/i }))
  expect(screen.getByText(message)).toBeVisible()
  expect(screen.getByRole('searchbox', { name: searchName })).toBeVisible()
  expect(screen.getByText('Enter coordinates manually')).toBeVisible()
  expect(requests).toHaveBeenCalledOnce()
  expect(locate).toHaveBeenCalledTimes(secure && failure ? 1 : 0)
})

const provider = 'https://api.bigdatacloud.net'
const nameUnavailable = 'Place name unavailable. Using your device coordinates.'

async function requestDeviceName(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Use my location' }))
  await user.click(screen.getByRole('button', { name: /share device location/i }))
}

test('device name lookup requires opt-in, omits credentials and uses the original coordinates for the forecast', async () => {
  const user = userEvent.setup()
  const locate = mockDeviceCoordinates()
  const lookup = deferred<Response>()
  const fetch = mockWeather((_request, url) => url.origin === provider ? lookup.promise : undefined)
  renderWeather()
  await user.click(screen.getByRole('button', { name: 'Use my location' }))
  expect(screen.getByText(/receives your public IP address/)).toBeVisible()
  expect(screen.getByRole('link', { name: /BigDataCloud privacy policy/ })).toBeVisible()
  expect(locate).not.toHaveBeenCalled()
  expect(fetch.mock.calls.some(([request]) => request.url.startsWith(provider))).toBe(false)
  await user.click(screen.getByRole('button', { name: /share device location/i }))
  expect(locate).toHaveBeenCalledOnce()
  expect(screen.getByText('Finding your place name…')).toBeVisible()
  const [[request]] = fetch.mock.calls.filter(([entry]) => entry.url.startsWith(provider))
  const url = new URL(request.url)
  expect(url.pathname).toBe('/data/reverse-geocode-client')
  expect([...url.searchParams]).toEqual([
    ['latitude', String(deviceCoordinates.latitude)], ['longitude', String(deviceCoordinates.longitude)], ['localityLanguage', 'en'],
  ])
  expect(request.method).toBe('GET')
  expect(request.credentials).toBe('omit')
  expect(request.referrerPolicy).toBe('no-referrer')
  expect(request.redirect).toBe('error')
  expect([...request.headers]).toEqual([])
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  expect(fetch.mock.calls.filter(([entry]) => entry.url.startsWith(provider))).toHaveLength(1)
  await act(async () => lookup.resolve(jsonResponse(reverseLocationFixture)))
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Fixture village')).toBeVisible()
  const forecast = fetch.mock.calls.find(([entry]) => entry.url.includes('/forecast'))?.[0]
  expect(new URL(forecast!.url).search).toBe('?latitude=25.594145&longitude=85.137618')
})

test('choosing coordinates only requests a forecast without looking up a name', async () => {
  const user = userEvent.setup()
  mockDeviceCoordinates()
  const fetch = mockWeather()
  renderWeather()
  await user.click(screen.getByRole('button', { name: 'Use my location' }))
  await user.click(screen.getByRole('button', { name: 'Use coordinates only' }))
  expect(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).toHaveTextContent('Current location')
  expect(fetch.mock.calls.some(([request]) => request.url.startsWith(provider))).toBe(false)
  expect(screen.queryByText(nameUnavailable)).not.toBeInTheDocument()
})

test('naming an already-selected GPS location keeps forecast and advisory requests unchanged', async () => {
  const user = userEvent.setup()
  mockDeviceCoordinates()
  const fetch = mockWeather((_request, url) => url.origin === provider ? Promise.resolve(jsonResponse(reverseLocationFixture)) : undefined)
  renderWeather()
  await user.click(screen.getByRole('button', { name: 'Use my location' }))
  await user.click(screen.getByRole('button', { name: 'Use coordinates only' }))
  const current = await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })
  expect(current).toHaveTextContent('Current location')
  expect(await screen.findByRole('list', { name: 'Activity advisories' })).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Change location' }))
  await requestDeviceName(user)
  expect(await within(current).findByText('Fixture village')).toBeVisible()
  for (const endpoint of ['/forecast', '/advisories', '/intelligence']) {
    expect(fetch.mock.calls.filter(([request]) => new URL(request.url).pathname.endsWith(endpoint))).toHaveLength(1)
  }
})

test('cancelling while the browser locates the device prevents a late position from being sent', async () => {
  const user = userEvent.setup()
  const locate = vi.fn<(success: PositionCallback) => void>()
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition: locate } }))
  const fetch = mockWeather()
  renderWeather()
  await requestDeviceName(user)
  expect(screen.getByText('Finding your position…')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Cancel device location' }))
  await act(async () => locate.mock.calls[0][0]({ coords: deviceCoordinates } as GeolocationPosition))
  expect(fetch).toHaveBeenCalledOnce()
  expect(screen.getByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
})

test.each([
  ['provider failure', () => jsonResponse({ error: sentinel }, { status: 503 }), /HTTP 503/],
  ['invalid JSON', () => new Response('Invalid provider response'), /could not be verified/],
  ['IP-based result', () => jsonResponse({ ...reverseLocationFixture, lookupSource: 'ipGeolocation' }), /could not be verified/],
  ['legacy IP-based result', () => jsonResponse({ ...reverseLocationFixture, lookupSource: 'ip geolocation' }), /could not be verified/],
  ['missing place name', () => jsonResponse({ ...reverseLocationFixture, locality: '', city: { name: sentinel } }), /did not provide a locality/],
] as const)('device GPS remains usable after %s', async (_scenario, response, message) => {
  const user = userEvent.setup()
  mockDeviceCoordinates()
  mockWeather(async (_request, url) => url.origin === provider ? response() : jsonResponse(forecastFixture(deviceCoordinates)))
  renderWeather()
  await requestDeviceName(user)
  expect(await screen.findByText(nameUnavailable)).toBeVisible()
  expect(screen.getByText(message)).toBeVisible()
  expect(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).toHaveTextContent('Current location')
  expect(screen.queryByText(/Fixture village|harmless-private-fixture-value/)).not.toBeInTheDocument()
})

test('the lookup times out while reading the body and still uses the device coordinates', async () => {
  vi.useFakeTimers()
  mockDeviceCoordinates()
  let request: Request | undefined
  mockWeather((entry, url) => {
    if (url.origin !== provider) return undefined
    request = entry
    const json = () => new Promise<never>((_resolve, reject) => {
      entry.signal.addEventListener('abort', () => reject(entry.signal.reason), { once: true })
    })
    return Promise.resolve(Object.assign(new Response(), { json }))
  })
  renderWeather()
  fireEvent.click(screen.getByRole('button', { name: 'Use my location' }))
  fireEvent.click(screen.getByRole('button', { name: /share device location/i }))
  await act(async () => { await vi.advanceTimersByTimeAsync(reverseGeocodingTimeoutMs - 1) })
  expect(screen.getByText('Finding your place name…')).toBeVisible()
  expect(request?.signal.aborted).toBe(false)
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  expect(request?.signal.aborted).toBe(true)
  expect(screen.getByText(nameUnavailable)).toBeVisible()
  expect(screen.getByText('The BigDataCloud lookup timed out.')).toBeVisible()
  expect(screen.getByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).toHaveTextContent('Current location')
})

test.each(['Cancel device location', 'Use coordinates now', 'Use saved farm location'])(
  'device lookup is cancelled by %s and ignores a late result', async (action) => {
    const user = userEvent.setup()
    mockDeviceCoordinates()
    const lookup = deferred<Response>()
    const fetch = mockWeather((_request, url) => {
      if (url.origin === provider) return lookup.promise
      if (url.pathname.endsWith('/farm')) return Promise.resolve(jsonResponse(sampleFarm))
    })
    renderWeather(farmer)
    await screen.findByRole('button', { name: 'Use saved farm location' })
    await requestDeviceName(user)
    const lookupRequest = fetch.mock.calls.find(([request]) => request.url.startsWith(provider))?.[0]
    await user.click(screen.getByRole('button', { name: action }))
    expect(lookupRequest?.signal.aborted).toBe(true)
    await act(async () => lookup.resolve(jsonResponse(reverseLocationFixture)))
    expect(screen.queryByText('Fixture village')).not.toBeInTheDocument()
    if (action === 'Cancel device location') {
      expect(screen.getByRole('button', { name: 'Use my location' })).toHaveFocus()
      expect(fetch.mock.calls.some(([request]) => request.url.includes('/forecast'))).toBe(false)
    } else {
      expect(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ }))
        .toHaveTextContent(action === 'Use coordinates now' ? 'Current location' : 'Demo Village')
    }
  },
)

test('forecast rejects invalid metadata or coordinates that disagree with the request', async () => {
  const user = userEvent.setup()
  let calls = 0
  mockWeather((_request, url) => {
    if (!url.pathname.endsWith('/forecast')) return undefined
    const forecast = forecastFixture({ latitude: calls === 0 ? 30 : 25, longitude: 80 })
    if (calls++ === 1) forecast.hourly.pop()
    return Promise.resolve(jsonResponse(forecast))
  })
  renderWeather()
  await enterCoordinates(user, '25', '80')
  expect(await screen.findByText('The backend returned an unexpected response. Try again.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Retry forecast' }))
  expect(await screen.findByText('The backend returned an unexpected response. Try again.')).toBeVisible()
  expect(screen.queryByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).not.toBeInTheDocument()
})

test('weather interpretation follows forecast timezones and distinguishes null from zero', () => {
  expect(describeWeather(0, false)).toEqual({ label: 'Clear sky', icon: 'moon' })
  expect(describeWeather(45, true)).toEqual({ label: 'Fog', icon: 'fog' })
  expect(describeWeather(97).label).toBe('Heavy thunderstorm')
  expect(describeWeather(null).label).toBe('Conditions unavailable')
  expect(describeWeather(4).label).toBe('Unknown conditions')
  expect(formatDirection(360)).toBe('N')
  expect(formatDirection(225)).toBe('SW')
  expect(formatDirection(null)).toBe('Unavailable')
  expect(formatMetric(-2.5, '°C')).toBe('-2.5 °C')
  expect(formatProbability(0)).toBe('0%')
  expect(formatProbability(null)).toBe('Unavailable')
  expect(forecastTimes('Asia/Kolkata').hour('2026-07-16T23:45:00Z')).toMatch(/5:15\s*am/i)
  expect(forecastTimes('Asia/Kolkata').instant('2026-07-16T23:45:00Z')).toMatch(/17 Jul/)
  expect(forecastTimes('Asia/Kolkata').localDate(new Date('2026-07-16T23:45:00Z'))).toBe('2026-07-17')
  expect(forecastTimes('America/New_York').day('2026-07-16')).toMatch(/16 Jul/)
})

test('dashboard shows modeled conditions and all local daily readings with source details', async () => {
  const user = userEvent.setup()
  mockWeather((_request, url) => url.pathname.endsWith('/forecast')
    ? Promise.resolve(jsonResponse(weatherDashboardFixture({ latitude: 25, longitude: 80 }))) : undefined)
  renderWeather()
  await enterCoordinates(user, '25', '80')
  const current = within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ }))
  expect(current.getByText('Partly cloudy · Night')).toBeVisible()
  expect(current.getByText(/16 Jul.*5:15/)).toBeVisible()
  const daily = within(within(screen.getByRole('list', { name: 'Daily forecast entries' })).getAllByRole('listitem')[0])
  expect(daily.queryByText('Today')).not.toBeInTheDocument()
  expect(daily.getByText('W · 270°')).not.toBeVisible()
  await user.click(daily.getByText('Wind and daylight'))
  expect(daily.getByText('W · 270°')).toBeVisible()
  expect(daily.getByText(/5:15\s*am/i)).toBeVisible()
  expect(daily.getByText(/6:45\s*pm/i)).toBeVisible()
  expect(screen.getByText('Unavailable from provider')).toBeVisible()
  await user.click(screen.getByText('Forecast coordinates'))
  expect(screen.getByText('25.5°, 85°')).toBeVisible()
})

test('analysis controls preserve mixed and missing data without refetching', async () => {
  const user = userEvent.setup()
  const forecast = weatherDashboardFixture({ latitude: 25, longitude: 80 })
  forecast.daily[3].precipitation_total_mm = null
  forecast.hourly[0].soil_temperature_0cm_c = null
  const requests = mockWeather((_request, url) => url.pathname.endsWith('/forecast') ? Promise.resolve(jsonResponse(forecast)) : undefined)
  renderWeather()
  await enterCoordinates(user, '25', '80')
  const rain = within(await screen.findByRole('region', { name: 'Rainfall analysis' }))
  const hourly = within(screen.getByRole('region', { name: 'Hourly forecast' }))
  expect(hourly.getByText('27 °C to 32.5 °C')).toBeVisible()
  expect(hourly.getByText('23 of 24 readings available')).toBeVisible()
  expect(rain.getByText('A complete total needs all seven daily amounts.')).toBeVisible()
  await user.selectOptions(rain.getByRole('combobox'), 'hourly')
  await user.click(rain.getByText('View hourly precipitation data table'))
  expect(rain.getAllByText('0 mm').length).toBeGreaterThan(0)
  await user.selectOptions(rain.getByRole('combobox'), 'chance')
  expect(rain.getAllByText('70%').length).toBeGreaterThan(0)
  const wind = within(screen.getByRole('region', { name: 'Wind analysis' }))
  expect(wind.getByText('SW · 225°')).toBeVisible()
  const soil = within(screen.getByRole('region', { name: 'Soil conditions' }))
  expect(soil.getByText('0.312 m³/m³', { selector: 'p' })).toBeVisible()
  await user.selectOptions(soil.getByLabelText('Soil variable and depth'), 'soil_temperature_0cm_c')
  expect(soil.getByText('Unavailable', { selector: 'p' })).toBeVisible()
  const et = within(screen.getByRole('region', { name: 'Reference evapotranspiration' }))
  await user.click(et.getByText('View daily et₀ data table'))
  expect(et.getByRole('cell', { name: '2.7 mm' })).toBeVisible()
  await user.selectOptions(et.getByLabelText('ET₀ period'), 'hourly')
  expect(et.getByRole('cell', { name: '0.038 mm' })).toBeVisible()
  expect(requests).toHaveBeenCalledTimes(4)
})

test('precipitation totals distinguish complete dry forecasts from partial forecasts', () => {
  expect(completeTotal([0, 1, 2, 3, 4, 5, 6])).toBe(21)
  expect(completeTotal([0, 0, 0, 0, 0, 0, 0])).toBe(0)
  expect(completeTotal([0, 1, 2, null, 4, 5, 6])).toBeNull()
})

test('uses a validated farm only on selection and keeps the choice during theme changes', async () => {
  const user = userEvent.setup()
  const gps = vi.fn()
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition: gps } }))
  const fetch = mockWeather((request, url) => {
    if (url.pathname.endsWith('/farm')) {
      expect(request.headers.get('Authorization')).toBe('Bearer fixture.farmer.token')
      return Promise.resolve(jsonResponse(sampleFarm))
    }
    expect(request.headers.has('Authorization')).toBe(false)
  })
  renderWeather(farmer)
  const saved = await screen.findByRole('button', { name: 'Use saved farm location' })
  expect(fetch.mock.calls.filter(([request]) => request.url.includes('/forecast'))).toHaveLength(0)
  expect(gps).not.toHaveBeenCalled()
  await user.click(saved)
  const current = within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ }))
  expect(current.getByText('Demo Village')).toBeVisible()
  const forecast = fetch.mock.calls.find(([request]) => request.url.includes('/forecast'))?.[0]
  expect(forecast?.url).toContain('latitude=25.59&longitude=85.13')
  expect(forecast?.headers.has('Authorization')).toBe(false)
  const requestsBeforeTheme = fetch.mock.calls.length
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  expect(current.getByText('Demo Village')).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(requestsBeforeTheme)
  await user.click(screen.getByRole('button', { name: 'Change location' }))
  await enterCoordinates(user, '21', '75')
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Selected coordinates')).toBeVisible()
  expect(fetch.mock.calls.filter(([request]) => request.url.includes('/farm'))).toHaveLength(1)
})

test.each([
  { profile: null, message: 'You haven’t created a farm profile.' },
  { profile: { ...sampleFarm, coordinates: null }, message: 'Your farm profile has no saved coordinates.' },
])('offers public weather when no saved coordinates are available', async ({ profile, message }) => {
  const request = mockWeather((_request, url) => url.pathname.endsWith('/farm') ? Promise.resolve(jsonResponse(profile)) : undefined)
  renderWeather(farmer)
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Manage farm profile' })).toHaveAttribute('href', '/farm-profile')
  expect(screen.queryByRole('button', { name: 'Use saved farm location' })).not.toBeInTheDocument()
  expect(screen.getByRole('searchbox', { name: searchName })).toBeEnabled()
  expect(request.mock.calls.some(([entry]) => entry.url.includes('/forecast'))).toBe(false)
})

test('farm service errors are safe and retry only the private lookup', async () => {
  const user = userEvent.setup()
  let calls = 0
  const fetch = mockWeather((_request, url) => {
    if (!url.pathname.endsWith('/farm')) return undefined
    return Promise.resolve(++calls === 1 ? jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 }) : jsonResponse(sampleFarm))
  })
  renderWeather(farmer)
  expect(await screen.findByText('Saved farm location unavailable')).toBeVisible()
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  expect(screen.getByRole('searchbox', { name: searchName })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Retry farm profile' }))
  expect(await screen.findByRole('button', { name: 'Use saved farm location' })).toBeEnabled()
  expect(fetch.mock.calls.some(([entry]) => entry.url.includes('/forecast'))).toBe(false)
})

test('an account change aborts the old farm lookup and ignores its late result', async () => {
  const late = deferred<Response>()
  const fetch = mockWeather((request, url) => {
    if (url.pathname.endsWith('/farm')) {
      return request.headers.get('Authorization') === 'Bearer fixture.farmer.token' ? late.promise : Promise.resolve(jsonResponse(null))
    }
  })
  const view = renderWeather(farmer)
  await waitFor(() => expect(fetch.mock.calls.find(([entry]) => entry.url.endsWith('/farm'))).toBeTruthy())
  const first = fetch.mock.calls.find(([entry]) => entry.url.endsWith('/farm'))?.[0]
  view.changeUser(otherFarmer)
  expect(first?.signal.aborted).toBe(true)
  expect(await screen.findByText('You haven’t created a farm profile.')).toBeVisible()
  await act(async () => late.resolve(jsonResponse(sampleFarm)))
  expect(screen.queryByText(/Demo Greenfield Farm/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Use saved farm location' })).not.toBeInTheDocument()
})

test('sign-out aborts a saved forecast and clears every preceding selection for that account', async () => {
  const user = userEvent.setup()
  const late = deferred<Response>()
  const fetch = mockWeather((_request, url) => {
    if (url.pathname.endsWith('/farm')) return Promise.resolve(jsonResponse(sampleFarm))
    if (url.searchParams.get('latitude') === '25.59') return late.promise
  })
  const view = renderWeather(farmer)
  await enterCoordinates(user, '21', '75')
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Selected coordinates')).toBeVisible()
  await user.click(await screen.findByRole('button', { name: 'Use saved farm location' }))
  await waitFor(() => expect(fetch.mock.calls.find(([entry]) => entry.url.includes('latitude=25.59'))).toBeTruthy())
  const prior = fetch.mock.calls.find(([entry]) => entry.url.includes('latitude=25.59'))?.[0]
  view.changeUser(null)
  expect(prior?.signal.aborted).toBe(true)
  expect(await screen.findByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBeNull()
  await act(async () => late.resolve(jsonResponse(forecastFixture({ latitude: 25.59, longitude: 85.13 }, 99))))
  expect(screen.queryByText(/Demo Village|Demo Greenfield Farm|99 °C/)).not.toBeInTheDocument()
})

test('a restored farm reference waits for sign-in, reads current coordinates and clears when the farm has no location', async () => {
  const user = userEvent.setup()
  let profile = sampleFarm
  const fetch = mockWeather((request, url) => url.pathname.endsWith('/farm') ? Promise.resolve().then(() => {
    expect(request.method).toBe('GET')
    expect(request.headers.get('Authorization')).toBe('Bearer fixture.farmer.token')
    return jsonResponse(profile)
  }) : undefined)
  const forecasts = () => fetch.mock.calls.map(([request]) => request.url).filter((url) => url.includes('/forecast?'))
  const first = renderWeather(farmer)
  await user.click(await screen.findByRole('button', { name: 'Use saved farm location' }))
  await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })
  expect(JSON.parse(sessionStorage.getItem(weatherLocationSessionKey)!)).toEqual({ owner: farmer.uid, choice: { kind: 'farm' } })
  first.unmount()
  profile = { ...sampleFarm, locality: 'Updated village', coordinates: { latitude: 26, longitude: 86 } }
  const second = renderWeather(farmer, { status: 'loading' })
  expect(screen.getByText('Restoring forecast location…')).toBeVisible()
  expect(forecasts()).toHaveLength(1)
  second.changeUser(farmer)
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Updated village')).toBeVisible()
  expect(forecasts()[1]).toContain('latitude=26&longitude=86')
  second.unmount()
  profile = { ...sampleFarm, coordinates: null }
  renderWeather(farmer)
  expect(await screen.findByText('Your farm profile has no saved coordinates.')).toBeVisible()
  await waitFor(() => expect(sessionStorage.getItem(weatherLocationSessionKey)).toBeNull())
  expect(forecasts()).toHaveLength(2)
})

test('an unavailable farm lookup keeps the reference and lets retry restore it', async () => {
  const user = userEvent.setup()
  const reference = JSON.stringify({ owner: farmer.uid, choice: { kind: 'farm' } })
  sessionStorage.setItem(weatherLocationSessionKey, reference)
  let attempts = 0
  const fetch = mockWeather((_request, url) => url.pathname.endsWith('/farm') ? Promise.resolve(++attempts === 1
    ? jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 }) : jsonResponse(sampleFarm)) : undefined)
  renderWeather(farmer)
  expect(await screen.findByText('Saved farm location unavailable')).toBeVisible()
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBe(reference)
  expect(fetch.mock.calls.some(([request]) => request.url.includes('/forecast?'))).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Retry farm profile' }))
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Demo Village')).toBeVisible()
})

test('GPS reload restores only the original coordinates and makes no repeat permission or name lookup request', async () => {
  const user = userEvent.setup()
  const locate = mockDeviceCoordinates()
  const fetch = mockWeather((_request, url) => url.origin === provider ? Promise.resolve(jsonResponse(reverseLocationFixture)) :
    url.pathname.endsWith('/farm') ? Promise.resolve(jsonResponse(null)) : undefined)
  const first = renderWeather(farmer)
  await requestDeviceName(user)
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Fixture village')).toBeVisible()
  expect(JSON.parse(sessionStorage.getItem(weatherLocationSessionKey)!)).toEqual({
    owner: farmer.uid, choice: { kind: 'device', coordinates: deviceCoordinates },
  })
  expect(localStorage.getItem(weatherLocationSessionKey)).toBeNull()
  first.unmount()
  renderWeather(farmer)
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Last device location')).toBeVisible()
  expect(locate).toHaveBeenCalledOnce()
  expect(fetch.mock.calls.filter(([request]) => request.url.startsWith(provider))).toHaveLength(1)
  expect(fetch.mock.calls.filter(([request]) => request.url.includes('/forecast?')).map(([request]) => new URL(request.url).search))
    .toEqual(Array(2).fill('?latitude=25.594145&longitude=85.137618'))
})

test('only the latest explicitly selected search result is restored and clearing survives a reload', async () => {
  const user = userEvent.setup()
  const fetch = mockWeather()
  const first = renderWeather()
  await enterCoordinates(user, '21', '75')
  await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })
  await user.click(screen.getByRole('button', { name: 'Change location' }))
  await user.type(screen.getByRole('searchbox', { name: searchName }), 'Example')
  await user.click(await screen.findByRole('button', { name: /Example Town, Example District, Bihar, India/ }))
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Example Town')).toBeVisible()
  first.unmount()
  const second = renderWeather()
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Example Town')).toBeVisible()
  expect(screen.getByRole('link', { name: 'GeoNames' })).toHaveAttribute('href', 'https://www.geonames.org/')
  expect(fetch.mock.calls.filter(([request]) => request.url.includes('/locations?'))).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Clear forecast location' }))
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBeNull()
  second.unmount()
  renderWeather()
  expect(screen.getByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
  expect(fetch.mock.calls.filter(([request]) => request.url.includes('/forecast?'))).toHaveLength(3)
})

test('opening the tab as a different account discards the old selection even after switching back', async () => {
  const fetch = mockWeather((_request, url) => url.pathname.endsWith('/farm') ? Promise.resolve(jsonResponse(null)) : undefined)
  sessionStorage.setItem(weatherLocationSessionKey, JSON.stringify({ owner: farmer.uid, choice: {
    kind: 'device', coordinates: deviceCoordinates,
  } }))
  const view = renderWeather(otherFarmer)
  expect(await screen.findByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBeNull()
  view.changeUser(farmer)
  await waitFor(() => expect(fetch.mock.calls.filter(([request]) => request.url.endsWith('/farm'))).toHaveLength(2))
  expect(fetch.mock.calls.some(([request]) => request.url.includes('/forecast?'))).toBe(false)
})

test('malformed storage is discarded and blocked storage still allows a location selection', async () => {
  const user = userEvent.setup()
  mockWeather()
  sessionStorage.setItem(weatherLocationSessionKey, JSON.stringify({ owner: null, choice: {
    kind: 'device', coordinates: { latitude: 91, longitude: 80 },
  } }))
  const first = renderWeather()
  expect(screen.getByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBeNull()
  first.unmount()
  vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('blocked') },
    setItem: () => { throw new Error('blocked') }, removeItem: () => { throw new Error('blocked') } })
  renderWeather()
  await enterCoordinates(user, '21', '75')
  expect(within(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).getByText('Selected coordinates')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Clear forecast location' }))
  expect(screen.getByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
})


test('renders the five advisory cards with forecast evidence, rule thresholds and source links', async () => {
  const user = userEvent.setup()
  const location = { latitude: 25, longitude: 80 }
  const advisory = advisoryFixture(location)
  advisory.advisories[0].evidence.push({ metric: 'reference_et0_total', value: 2.65, unit: 'mm', soil_estimate: false })
  const requests = mockWeather((_request, url) => {
    if (url.pathname.endsWith('/advisories')) return Promise.resolve(jsonResponse(advisory))
    if (url.pathname.endsWith('/forecast')) {
      return Promise.resolve(jsonResponse({ ...forecastFixture(location), retrieved_at: advisory.retrieved_at }))
    }
  })
  renderWeather()
  await enterCoordinates(user, '25', '80')
  const region = within(await screen.findByRole('region', { name: 'Smart Farming Advisories' }))
  const list = await region.findByRole('list', { name: 'Activity advisories' })
  const cards = Array.from(list.children) as HTMLElement[]
  expect(cards).toHaveLength(5)
  expect(within(cards[0]).getByRole('heading', { name: 'Irrigation' })).toBeVisible()
  expect(within(cards[0]).getByText('Caution')).toBeVisible()
  expect(within(cards[4]).getByText('Insufficient data')).toBeVisible()
  const detail = within(cards[0])
  await user.click(detail.getByText('Why this advice?'))
  expect(detail.getByText('5 mm', { exact: true })).toBeVisible()
  expect(detail.getByText('2.65 mm', { exact: true })).toBeVisible()
  expect(detail.getByText(/at least 5 mm/)).toBeVisible()
  expect(detail.getByText(/Missing forecast evidence/)).toBeVisible()
  expect(detail.getByRole('link', { name: 'Fixture guidance source' })).toHaveAttribute('href', 'https://guidance.example.test/')
  await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })
  expect(region.queryByText('Advisories use a different forecast snapshot')).not.toBeInTheDocument()
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  expect(detail.getByText('5 mm', { exact: true })).toBeVisible()
  expect(requests.mock.calls.filter(([request]) => request.url.includes('/advisories'))).toHaveLength(1)
})


test('advisory failure and retry do not affect the forecast and a different snapshot is disclosed', async () => {
  const user = userEvent.setup()
  const first = deferred<Response>()
  let advisoryCalls = 0
  const requests = mockWeather((_request, url) => {
    if (!url.pathname.endsWith('/advisories')) return undefined
    return ++advisoryCalls === 1 ? first.promise : Promise.resolve(jsonResponse(advisoryFixture({ latitude: 25, longitude: 80 })))
  })
  renderWeather()
  await enterCoordinates(user, '25', '80')
  expect(await screen.findByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).toBeVisible()
  expect(screen.getByText('Loading farming advisories…')).toBeVisible()
  await act(async () => first.resolve(jsonResponse(errorEnvelope('BAD_GATEWAY'), { status: 502 })))
  expect(await screen.findByText('Farming advisories unavailable')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Retry advisories' }))
  expect(await screen.findByText('Advisories use a different forecast snapshot')).toBeVisible()
  expect(requests.mock.calls.filter(([request]) => request.url.includes('/forecast'))).toHaveLength(1)
  expect(advisoryCalls).toBe(2)
})


test('location switching aborts obsolete advisories and ignores the late response', async () => {
  const user = userEvent.setup()
  const pending = deferred<Response>()
  const old = { latitude: 25, longitude: 80 }
  const fetch = mockWeather((_request, url) => url.pathname.endsWith('/advisories') && url.searchParams.get('latitude') === '25'
    ? pending.promise : undefined)
  renderWeather()
  await enterCoordinates(user, '25', '80')
  expect(screen.getByText('Loading farming advisories…')).toBeVisible()
  const first = fetch.mock.calls.find(([request]) => request.url.includes('/advisories'))?.[0]
  await user.click(screen.getByRole('button', { name: 'Change location' }))
  await enterCoordinates(user, '26', '80')
  expect(await screen.findByRole('list', { name: 'Activity advisories' })).toBeVisible()
  expect(first?.signal.aborted).toBe(true)
  const late = advisoryFixture(old)
  late.advisories[0].recommendation = 'Stale advisory sentinel'
  await act(async () => pending.resolve(jsonResponse(late)))
  expect(screen.queryByText('Stale advisory sentinel')).not.toBeInTheDocument()
})


test('expired advice is withheld and refreshing requests only the advisories', async () => {
  const user = userEvent.setup()
  let calls = 0
  const requests = mockWeather((_request, url) => url.pathname.endsWith('/advisories')
    ? Promise.resolve(jsonResponse(advisoryFixture({ latitude: 25, longitude: 80 }, Date.now() - (++calls === 1 ? 600_000 : 0))))
    : undefined)
  renderWeather()
  await enterCoordinates(user, '25', '80')
  expect(await screen.findByText('Advisory forecast expired')).toBeVisible()
  expect(screen.queryByRole('list', { name: 'Activity advisories' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Refresh advisories' }))
  expect(await screen.findByRole('list', { name: 'Activity advisories' })).toBeVisible()
  expect(requests.mock.calls.filter(([request]) => request.url.includes('/forecast'))).toHaveLength(1)
})


test('advanced panels show ranked windows, crop stages and forecast-only hazards without theme refetching', async () => {
  const user = userEvent.setup()
  const fetch = mockWeather()
  renderWeather()
  await enterCoordinates(user, '25', '80')
  const panel = within(await screen.findByRole('region', { name: 'Weather planning and risks' }))
  expect(await panel.findByRole('heading', { name: 'Strong wind or gusts' })).toBeVisible()
  const jumpLinks = within(await screen.findByRole('navigation', { name: 'Weather sections' }))
  expect(jumpLinks.getAllByRole<HTMLAnchorElement>('link').map((link) => link.hash)).toEqual([
    '#current-weather-title', '#hourly-weather-title', '#daily-weather-title', '#weather-risks',
    '#weather-farm-work', '#weather-advisories', '#weather-measurements', '#weather-source-title',
  ])
  const sectionOrder = ['Last retrieved conditions', 'Hourly forecast', 'Seven-day forecast', 'Extreme weather risk indicators',
    'Smart Farming Advisories', 'Forecast measurements', 'Source and freshness'].map((name) => screen.getByRole('heading', { name }))
  sectionOrder.slice(1).forEach((current, index) => {
    expect(sectionOrder[index].compareDocumentPosition(current)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })
  expect(panel.getByText('FutureCrop forecast screening. Check IMD for official warnings.')).toBeVisible()
  await user.click(panel.getByText('Farming activity planner'))
  const windows = await panel.findByRole('list', { name: 'Ranked activity windows' })
  expect(within(windows).getByRole('heading', { name: /Window 1 · 3 h/ })).toBeVisible()
  await user.selectOptions(panel.getByRole('combobox', { name: 'Farming activity' }), 'irrigation')
  expect(await panel.findByRole('heading', { name: /Window 1 · 24 h/ })).toBeVisible()
  await user.click(panel.getByText('Crop-specific weather guidance'))
  await user.selectOptions(panel.getByRole('combobox', { name: 'Crop' }), 'potato')
  await user.click(panel.getByText('Weather-based disease indicators'))
  expect(await panel.findByRole('heading', { name: 'Potato late blight' })).toBeVisible()
  await user.selectOptions(panel.getByRole('combobox', { name: 'Growth stage' }), 'tuber-bulking')
  expect(await panel.findByRole('heading', { name: 'Potato · Tuber bulking' })).toBeVisible()
  expect(panel.getByText('Weather cue for scouting')).toBeVisible()
  const beforeTheme = fetch.mock.calls.length
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  expect(panel.getByRole('heading', { name: 'Potato · Tuber bulking' })).toBeVisible()
  expect(fetch.mock.calls).toHaveLength(beforeTheme)
  await user.selectOptions(panel.getByRole('combobox', { name: 'Crop' }), 'other')
  expect(await panel.findByRole('heading', { name: 'General crop-weather guidance' })).toBeVisible()
})


test('saved crops require explicit selection and cannot survive switching accounts', async () => {
  const user = userEvent.setup()
  const fetch = mockWeather((request, url) => {
    if (url.pathname.endsWith('/farm')) {
      return Promise.resolve(jsonResponse(request.headers.get('Authorization') === 'Bearer fixture.farmer.token'
        ? { ...sampleFarm, current_crops: ['Paddy', 'Private fixture crop note'] } : null))
    }
  })
  const view = renderWeather(farmer)
  await enterCoordinates(user, '25', '80')
  const panel = within(await screen.findByRole('region', { name: 'Weather planning and risks' }))
  await user.click(panel.getByText('Crop-specific weather guidance'))
  const saved = await panel.findByRole('combobox', { name: 'Use a crop from my farm' })
  const intelligenceRequests = () => fetch.mock.calls.map(([request]) => request).filter(({ url }) => url.includes('/intelligence'))
  expect(intelligenceRequests().every(({ url }) => !new URL(url).searchParams.has('crop'))).toBe(true)
  expect(within(saved).getByRole('option', { name: 'Rice' })).toBeVisible()
  await user.selectOptions(saved, 'rice')
  await waitFor(() => expect(new URL(intelligenceRequests().at(-1)!.url).searchParams.get('crop')).toBe('rice'))
  expect(intelligenceRequests().every((request) => !request.headers.has('Authorization') && !request.url.includes('Private'))).toBe(true)
  view.changeUser(otherFarmer)
  expect(await screen.findByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
  expect(sessionStorage.getItem(weatherLocationSessionKey)).toBeNull()
  await enterCoordinates(user, '25', '80')
  const newPanel = within(await screen.findByRole('region', { name: 'Weather planning and risks' }))
  await user.click(newPanel.getByText('Crop-specific weather guidance'))
  expect(await newPanel.findByRole('heading', { name: 'General crop-weather guidance' })).toBeVisible()
  expect(newPanel.getByRole('combobox', { name: 'Crop' })).toHaveValue('')
  expect(newPanel.queryByRole('combobox', { name: 'Use a crop from my farm' })).not.toBeInTheDocument()
})


test('weather intelligence hides expired evidence and refreshes separately from the forecast', async () => {
  const user = userEvent.setup()
  let calls = 0
  const fetch = mockWeather((_request, url) => url.pathname.endsWith('/intelligence')
    ? Promise.resolve(jsonResponse(intelligenceFixture({ latitude: 25, longitude: 80 }, intelligenceSelection(url),
      Date.now() - (++calls === 1 ? 600_000 : 0)))) : undefined)
  renderWeather()
  await enterCoordinates(user, '25', '80')
  const panel = within(await screen.findByRole('region', { name: 'Weather planning and risks' }))
  expect(await panel.findByText('Weather planning forecast expired')).toBeVisible()
  expect(panel.queryByText('Strong wind or gusts')).not.toBeInTheDocument()
  await user.click(panel.getByRole('button', { name: 'Refresh weather intelligence' }))
  expect(await panel.findByRole('heading', { name: 'Strong wind or gusts' })).toBeVisible()
  expect(fetch.mock.calls.filter(([request]) => request.url.includes('/forecast'))).toHaveLength(1)
})
