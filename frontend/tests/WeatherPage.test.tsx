// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import { moduleNavigation } from '../src/navigation/modules'
import { WeatherPage } from '../src/pages/weather/WeatherPage'
import { completeTotal, describeWeather, forecastTimes, formatDirection, formatMetric, formatProbability } from '../src/pages/weather/weatherFormatting'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules, sentinel } from './fixtures/api'
import { exampleLocations, forecastFixture, weatherDashboardFixture } from './fixtures/weather'

// jsdom has no layout. Real SVG sizing, keyboard tooltips and contrast are checked in Playwright.
vi.mock('recharts', async (importOriginal) => ({
  ...await importOriginal<typeof import('recharts')>(),
  ResponsiveContainer: () => null,
}))

const weather = moduleNavigation.find(({ id }) => id === 'weather')!
const searchName = 'Search Indian places or postal codes'

function renderWeather() {
  return render(<MemoryRouter initialEntries={['/weather']}><WeatherPage module={weather} /></MemoryRouter>)
}

function mockWeather(override?: (request: Request, url: URL) => Promise<Response> | undefined) {
  return mockFetch(async (request) => {
    const url = new URL(request.url)
    if (url.pathname.endsWith('/weather/status')) return jsonResponse(registryModules[1])
    const response = override?.(request, url)
    if (response) return response
    if (url.pathname.endsWith('/weather/locations')) return jsonResponse(exampleLocations)
    if (url.pathname.endsWith('/weather/forecast')) {
      return jsonResponse(forecastFixture({ latitude: Number(url.searchParams.get('latitude')), longitude: Number(url.searchParams.get('longitude')) }))
    }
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
  expect(await screen.findByText('23 planned features')).toBeVisible()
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
  const current = await screen.findByRole('region', { name: 'Current conditions' })
  expect(within(current).getByText('31 °C')).toBeVisible()
  expect(within(current).getByText('Partly cloudy · Day')).toBeVisible()
  expect(within(current).getByText('0 mm')).toBeVisible()
  expect(within(current).getAllByText('Unavailable')).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'GeoNames' })).toBeVisible()
  expect(screen.getByText('Cached · 32s old at request')).toBeVisible()
  const hourly = screen.getByRole('region', { name: 'Hourly forecast' })
  const disclosure = within(hourly).getByText('View temperature data table')
  expect(disclosure.closest('details')).not.toHaveAttribute('open')
  await user.click(disclosure)
  expect(disclosure.closest('details')).toHaveAttribute('open')
  expect(within(hourly).getAllByRole('row')).toHaveLength(25)
  await user.click(within(hourly).getByRole('button', { name: '48 hours' }))
  expect(within(hourly).getAllByRole('row')).toHaveLength(49)
  expect(requests).toHaveBeenCalledTimes(3)
  expect(within(screen.getByRole('list', { name: 'Daily forecast entries' })).getAllByRole('listitem')).toHaveLength(7)
  const query = new URL(requests.mock.calls.at(-1)![0].url).searchParams
  expect(query.get('latitude')).toBe('26.81')
  expect(query.get('longitude')).toBe('82.72')
})

test('search exposes a safe error and retries into the empty state', async () => {
  const user = userEvent.setup()
  let searches = 0
  mockWeather(async (_request, url) => {
    if (url.pathname.endsWith('/weather/locations')) {
      return ++searches === 1 ? jsonResponse(errorEnvelope('RATE_LIMITED'), { status: 429 }) : jsonResponse({ ...exampleLocations, results: [] })
    }
    throw new Error('Weather should wait for a location.')
  })
  renderWeather()
  await user.type(screen.getByRole('searchbox', { name: searchName }), 'Missing place')
  expect(await screen.findByText('Too many requests. Try again later.')).toBeVisible()
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Retry search' }))
  expect(await screen.findByText(/No locations found/)).toBeVisible()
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
  expect(await screen.findByRole('region', { name: 'Current conditions' })).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Choose a location' })).getByText('Selected coordinates')).toHaveFocus()
  const query = new URL(requests.mock.calls.at(-1)![0].url).searchParams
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
  const current = await screen.findByRole('region', { name: 'Current conditions' })
  await act(async () => { old.resolve(jsonResponse(forecastFixture({ latitude: 10, longitude: 80 }, 99))) })
  expect(within(current).getAllByText('Unavailable')).toHaveLength(3)
  expect(screen.queryByText('99 °C')).not.toBeInTheDocument()
  expect(requests).toHaveBeenCalledTimes(4)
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
  expect(screen.getByText(message)).toBeVisible()
  expect(screen.getByRole('searchbox', { name: searchName })).toBeVisible()
  expect(screen.getByText('Enter coordinates manually')).toBeVisible()
  expect(requests).toHaveBeenCalledOnce()
  expect(locate).toHaveBeenCalledTimes(secure && failure ? 1 : 0)
})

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
  expect(screen.queryByRole('region', { name: 'Current conditions' })).not.toBeInTheDocument()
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
  expect(forecastTimes('America/New_York').day('2026-07-16')).toMatch(/16 Jul/)
})

test('dashboard shows modeled conditions and all local daily readings with source details', async () => {
  const user = userEvent.setup()
  mockWeather((_request, url) => url.pathname.endsWith('/forecast')
    ? Promise.resolve(jsonResponse(weatherDashboardFixture({ latitude: 25, longitude: 80 }))) : undefined)
  renderWeather()
  await enterCoordinates(user, '25', '80')
  const current = within(await screen.findByRole('region', { name: 'Current conditions' }))
  expect(current.getByText('Partly cloudy · Night')).toBeVisible()
  expect(current.getByText(/16 Jul.*5:15/)).toBeVisible()
  const daily = within(within(screen.getByRole('list', { name: 'Daily forecast entries' })).getAllByRole('listitem')[0])
  expect(daily.getByText('Today')).toBeVisible()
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
  expect(requests).toHaveBeenCalledTimes(2)
})

test('precipitation totals distinguish complete dry forecasts from partial forecasts', () => {
  expect(completeTotal([0, 1, 2, 3, 4, 5, 6])).toBe(21)
  expect(completeTotal([0, 0, 0, 0, 0, 0, 0])).toBe(0)
  expect(completeTotal([0, 1, 2, null, 4, 5, 6])).toBeNull()
})
