import { exampleLocations, forecastFixture, weatherDashboardFixture } from '../tests/fixtures/weather'
import { advisoryFixture } from '../tests/fixtures/advisories'
import { intelligenceFixture, intelligenceSelection } from '../tests/fixtures/intelligence'
import { clickWorkspaceControl, expect, test, setAppearance } from './fixtures'
import { apiOrigin, devOrigin } from './servers'

const locationsPath = '/api/v1/weather/locations'
const forecastPath = '/api/v1/weather/forecast'
const advisoryPath = '/api/v1/weather/advisories'
const intelligencePath = '/api/v1/weather/intelligence'
const cors = { 'access-control-allow-origin': devOrigin }

test('real shell and module status support responsive search, selection and stable forecast across themes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const weatherRequests: string[] = []
  const { latitude, longitude } = exampleLocations.results[1]
  const advisory = advisoryFixture({ latitude, longitude })
  let advisoryRequests = 0
  const planningRequests: string[] = []
  await page.route(`${apiOrigin}${intelligencePath}?*`, (route) => {
    const url = new URL(route.request().url())
    planningRequests.push(url.search)
    return route.fulfill({ headers: cors, json: intelligenceFixture({ latitude, longitude }, intelligenceSelection(url), Date.parse(advisory.retrieved_at)) })
  })
  await page.route(`${apiOrigin}${advisoryPath}?*`, (route) => {
    advisoryRequests += 1
    return route.fulfill({ headers: cors, json: advisory })
  })
  await page.route(`${apiOrigin}${locationsPath}?*`, async (route) => {
    const url = new URL(route.request().url())
    weatherRequests.push(url.searchParams.get('q') ?? '')
    await route.fulfill({ json: exampleLocations, headers: cors })
  })
  await page.route(`${apiOrigin}${forecastPath}?*`, async (route) => {
    const url = new URL(route.request().url())
    weatherRequests.push(url.search)
    expect(url.searchParams.get('latitude')).toBe(String(latitude))
    expect(url.searchParams.get('longitude')).toBe(String(longitude))
    await route.fulfill({ json: { ...weatherDashboardFixture({ latitude, longitude }), retrieved_at: advisory.retrieved_at }, headers: cors })
  })
  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto('/weather')
  await expect(page.getByText('Module information loaded.', { exact: true })).toHaveCount(1)
  expect(weatherRequests).toEqual([])
  await page.getByRole('searchbox', { name: 'Search Indian places or postal codes' }).fill('800001')
  await page.getByRole('button', { name: 'Example Town, Second District, Uttar Pradesh, India' }).click()
  await expect(page.getByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ }).getByText('31 °C')).toBeVisible()
  const hourly = page.getByRole('region', { name: 'Hourly forecast' })
  await expect(hourly.getByRole('button', { name: '24 hours' })).toHaveAttribute('aria-pressed', 'true')
  await hourly.getByText('View temperature data table').click()
  await expect(hourly.getByRole('row')).toHaveCount(25)
  await hourly.getByRole('button', { name: '48 hours' }).click()
  await expect(hourly.getByRole('row')).toHaveCount(49)
  await hourly.getByText('View temperature data table').click()
  await expect(page.getByRole('region', { name: 'Seven-day forecast' }).getByRole('listitem')).toHaveCount(7)
  await expect(page.getByRole('region', { name: 'Rainfall analysis' })).toContainText('21 mm')
  await expect(page.getByRole('region', { name: 'Wind analysis' })).toContainText('SW · 225°')
  const soil = page.getByRole('region', { name: 'Soil conditions' })
  await soil.getByRole('combobox', { name: 'Soil variable and depth' }).selectOption('soil_temperature_0cm_c')
  await expect(soil).toContainText('25.2 °C')
  const planning = page.getByRole('region', { name: 'Weather planning and risks' })
  await expect(planning.getByRole('heading', { name: 'Strong wind or gusts' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Weather sections' }).getByRole('link', { name: 'Extreme weather risk indicators' }).click()
  await expect(page).toHaveURL(/#weather-risks$/)
  await expect(planning.getByRole('heading', { name: 'Extreme weather risk indicators' })).toBeFocused()
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const chart = hourly.getByRole('application', { name: /temperature forecast/i })
  await expect(chart).toBeVisible()
  await expect(chart.locator('.recharts-line-curve').first()).toHaveAttribute('d', /^M.+M/)
  await hourly.getByRole('button', { name: '48 hours' }).focus()
  await page.keyboard.press('Tab')
  await expect(chart).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(hourly.getByRole('status')).toContainText(/16 Jul.*IST/)
  await expect(hourly.getByRole('status')).toContainText(/Feels like.*°C/)
  await page.keyboard.press('Tab')
  await expect(hourly.getByText('View temperature data table')).toBeFocused()
  const widthOf = () => chart.evaluate((node) => Math.round(node.getBoundingClientRect().width))
  const geometry = () => page.locator('.weather-dashboard section').evaluateAll((sections) => sections.map((section) => {
    const { x, y, width, height } = section.getBoundingClientRect()
    return [x, y + scrollY, width, height]
  }).flat())
  for (const width of [320, 393, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 852 })
    const target = await hourly.locator('.weather-chart').evaluate((el) => Math.round(el.getBoundingClientRect().width))
    await expect.poll(widthOf).toBe(target)
    await setAppearance(theme, 'light')
    const light = await geometry()
    await setAppearance(theme, 'dark')
    const dark = await geometry()
    expect(Math.max(...light.map((value, index) => Math.abs(value - dark[index])))).toBeLessThanOrEqual(0.6)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await expect(hourly.getByRole('button', { name: '48 hours' })).toHaveAttribute('aria-pressed', 'true')
  await expect(soil.getByRole('combobox', { name: 'Soil variable and depth' })).toHaveValue('soil_temperature_0cm_c')
  const advisories = page.getByRole('region', { name: 'Smart Farming Advisories' })
  const cards = advisories.getByRole('list', { name: 'Activity advisories' }).locator(':scope > li')
  await expect(cards).toHaveCount(5)
  await expect(advisories.getByText('Advisories use a different forecast snapshot')).toBeHidden()
  await cards.first().getByText('Why this advice?').click()
  await setAppearance(theme, 'light')
  await expect(cards.first().getByText('5 mm', { exact: true })).toBeVisible()
  await expect(cards.first().getByRole('link', { name: 'Fixture guidance source' })).toBeVisible()
  expect(advisoryRequests).toBe(1)
  await planning.getByText('Farming activity planner').click()
  await planning.getByRole('combobox', { name: 'Farming activity' }).selectOption('irrigation')
  await expect(planning.getByRole('heading', { name: 'Window 1 · 24 h' })).toBeVisible()
  await planning.getByText('Crop-specific weather guidance').click()
  await planning.getByRole('combobox', { name: 'Crop', exact: true }).selectOption('potato')
  await planning.getByRole('combobox', { name: 'Growth stage' }).selectOption('tuber-bulking')
  await planning.getByText('Weather-based disease indicators').click()
  await expect(planning.getByRole('heading', { name: 'Potato late blight' })).toBeVisible()
  await expect(planning.getByText('Weather cue for scouting')).toBeVisible()
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await expect(page.getByRole('region', { name: 'अभी का मौसम' })).toContainText('31 °C')
  const hindiAdvisories = page.getByRole('region', { name: 'खेती के लिए मौसम की सलाह' })
  await expect(hindiAdvisories).toContainText('5 mm')
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 393, 1440]) {
    await page.setViewportSize({ width, height: 852 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await setAppearance(page.getByRole('switch', { name: 'गहरा मोड' }), 'dark')
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await clickWorkspaceControl(page.getByRole('button', { name: 'English' }))
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(planningRequests).toHaveLength(4)
  expect(weatherRequests).toEqual(['800001', '?latitude=26.81&longitude=82.72'])
})

test('device location handles denial, supports coordinates only, and resolves a name after retry and consent', async ({ page }) => {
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
  const lookups: string[] = []
  await page.route(`${apiOrigin}${advisoryPath}?*`, (route) => route.fulfill({
    headers: cors, json: advisoryFixture({ latitude: 25.594145, longitude: 85.137618 }),
  }))
  await page.route(`${apiOrigin}${intelligencePath}?*`, (route) => route.fulfill({ headers: cors,
    json: intelligenceFixture({ latitude: 25.594145, longitude: 85.137618 }, intelligenceSelection(new URL(route.request().url()))),
  }))
  await page.route('https://api.bigdatacloud.net/data/reverse-geocode-client?*', async (route) => {
    const request = route.request()
    lookups.push(new URL(request.url()).search)
    expect(request.method()).toBe('GET')
    expect(request.headers()).not.toHaveProperty('authorization')
    expect(request.headers()).not.toHaveProperty('referer')
    if (lookups.length === 1) return route.abort('blockedbyclient')
    await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { lookupSource: 'coordinates', city: 'Fixture village' } })
  })
  await page.route(`${apiOrigin}${forecastPath}?*`, async (route) => {
    requested.push(new URL(route.request().url()).search)
    await route.fulfill({ json: forecastFixture({ latitude: 25.594145, longitude: 85.137618 }), headers: cors })
  })
  await page.goto('/weather')
  await expect(page.getByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
  await expect(page.getByText(/access was denied/)).toBeHidden()
  expect(requested).toEqual([])
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(page.getByText(/receives your public IP address/)).toBeVisible()
  expect(lookups).toEqual([])
  await page.getByRole('button', { name: /share device location/i }).click()
  await expect(page.getByText(/access was denied/)).toBeVisible()
  await expect(page.getByText('internal location diagnostics')).toBeHidden()
  expect(requested).toEqual([])
  await page.getByRole('button', { name: 'Use my location' }).click()
  await page.getByRole('button', { name: 'Use coordinates only' }).click()
  await expect(page.getByRole('region', { name: 'Choose a location' }).getByText('Current location', { exact: true })).toBeFocused()
  await expect(page.getByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })).toBeVisible()
  expect(lookups).toEqual([])
  expect(requested).toEqual(['?latitude=25.594145&longitude=85.137618'])
  await page.getByRole('button', { name: 'Change location' }).click()
  await page.getByRole('button', { name: 'Use my location' }).click()
  await page.getByRole('button', { name: /share device location/i }).click()
  await expect(page.getByText(/browser could not reach BigDataCloud/)).toBeVisible()
  const current = page.getByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })
  await expect(current).toContainText('Current location')
  await page.getByRole('button', { name: 'Retry name lookup' }).click()
  const share = page.getByRole('button', { name: /share device location/i })
  await expect(share).toBeFocused()
  expect(lookups).toHaveLength(1)
  await share.click()
  await expect(current).toContainText('Fixture village')
  expect(lookups).toEqual(Array(2).fill('?latitude=25.594145&longitude=85.137618&localityLanguage=en'))
  expect(requested).toHaveLength(1)
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])
})
