import { exampleLocations, forecastFixture } from '../tests/fixtures/weather'
import { expect, test } from './fixtures'
import { apiOrigin, devOrigin } from './servers'

const locationsPath = '/api/v1/weather/locations'
const forecastPath = '/api/v1/weather/forecast'
const cors = { 'access-control-allow-origin': devOrigin }

test('real shell and module status support responsive search, selection and stable forecast across themes', async ({ page }) => {
  const weatherRequests: string[] = []
  await page.route(`${apiOrigin}${locationsPath}?*`, async (route) => {
    const url = new URL(route.request().url())
    weatherRequests.push(url.searchParams.get('q') ?? '')
    await route.fulfill({ json: exampleLocations, headers: cors })
  })
  await page.route(`${apiOrigin}${forecastPath}?*`, async (route) => {
    const url = new URL(route.request().url())
    weatherRequests.push(url.search)
    const { latitude, longitude } = exampleLocations.results[1]
    expect(url.searchParams.get('latitude')).toBe(String(latitude))
    expect(url.searchParams.get('longitude')).toBe(String(longitude))
    await route.fulfill({ json: forecastFixture({ latitude, longitude }), headers: cors })
  })
  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto('/weather')
  await expect(page.getByText('23 planned features')).toBeVisible()
  expect(weatherRequests).toEqual([])
  await page.getByRole('searchbox', { name: 'Search Indian places or postal codes' }).fill('800001')
  await page.getByRole('button', { name: 'Example Town, Second District, Uttar Pradesh, India' }).click()
  await expect(page.getByRole('region', { name: 'Current conditions' }).getByText('31 °C')).toBeVisible()
  const hourly = page.getByRole('region', { name: '48-hour forecast' })
  await expect(hourly.getByRole('listitem')).toHaveCount(8)
  await hourly.getByText('Show remaining 40 hours').click()
  await expect(hourly.getByRole('listitem')).toHaveCount(48)
  await expect(page.getByRole('region', { name: 'Seven-day forecast' }).getByRole('listitem')).toHaveCount(7)
  const before = await page.getByRole('region', { name: 'Current conditions' }).boundingBox()
  const theme = page.getByRole('combobox', { name: 'Theme' })
  await theme.selectOption('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(hourly.getByRole('listitem')).toHaveCount(48)
  const after = await page.getByRole('region', { name: 'Current conditions' }).boundingBox()
  expect([after?.width, after?.height]).toEqual([before?.width, before?.height])
  expect(weatherRequests).toEqual(['800001', '?latitude=26.81&longitude=82.72'])
  await page.setViewportSize({ width: 320, height: 568 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('device location waits for an explicit click, handles denial, and reuses the forecast path', async ({ page }) => {
  await page.addInitScript(() => {
    let calls = 0
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition(success: PositionCallback, failure: PositionErrorCallback) {
        if (++calls === 1) failure({ code: 1, message: 'internal location diagnostics' } as GeolocationPositionError)
        else success({ coords: { latitude: 25.594145, longitude: 85.137618 } } as GeolocationPosition)
      },
    } })
  })
  const requested: string[] = []
  await page.route(`${apiOrigin}${forecastPath}?*`, async (route) => {
    requested.push(new URL(route.request().url()).search)
    await route.fulfill({ json: forecastFixture({ latitude: 25.5941, longitude: 85.1376 }), headers: cors })
  })
  await page.goto('/weather')
  await expect(page.getByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
  await expect(page.getByText(/access was denied/)).toBeHidden()
  expect(requested).toEqual([])
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(page.getByText(/access was denied/)).toBeVisible()
  await expect(page.getByText('internal location diagnostics')).toBeHidden()
  expect(requested).toEqual([])
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(page.getByText('Current location', { exact: true })).toBeFocused()
  await expect(page.getByRole('region', { name: 'Current conditions' })).toBeVisible()
  expect(requested).toEqual(['?latitude=25.5941&longitude=85.1376'])
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])
})
