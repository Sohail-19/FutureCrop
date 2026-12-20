import { sampleFarm, sampleFarmer } from '../tests/fixtures/profiles'
import { forecastFixture } from '../tests/fixtures/weather'
import { advisoryFixture } from '../tests/fixtures/advisories'
import { intelligenceFixture, intelligenceSelection } from '../tests/fixtures/intelligence'
import { mockBrowserSession } from './profileFixtures'
import { clickWorkspaceControl, expect, test, setAppearance } from './fixtures'
import { apiOrigin, devOrigin } from './servers'

test('protected profile editor validates, saves and preserves input while changing themes', async ({ page }) => {
  await mockBrowserSession(page, true)
  const writes: unknown[] = []
  await page.route(apiOrigin + '/api/v1/profile', async (route) => {
    const request = route.request()
    const headers = {
      'access-control-allow-origin': devOrigin,
      'access-control-allow-methods': 'GET, PUT',
      'access-control-allow-headers': 'authorization, content-type',
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    expect(request.headers().authorization).toBe('Bearer browser.fixture.token')
    if (request.method() === 'GET') return route.fulfill({ headers, contentType: 'application/json', body: 'null' })
    expect(request.method()).toBe('PUT')
    const draft = request.postDataJSON()
    writes.push(draft)
    return route.fulfill({
      headers, json: { ...draft, created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:01Z' },
    })
  })

  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto('/profile')
  const create = page.getByRole('button', { name: 'Create farmer profile' })
  await expect(create).toBeVisible()
  await create.click()
  const form = page.getByRole('form', { name: 'Farmer profile details' })
  await form.getByRole('button', { name: 'Save profile' }).click()
  expect(writes).toHaveLength(0)
  const name = form.getByRole('textbox', { name: 'Full name' })
  await name.fill('Browser fixture farmer')
  await form.getByRole('textbox', { name: /phone/i }).fill('+91 99999 00000')
  await setAppearance(page.getByRole('switch', { name: 'Dark mode' }), 'dark')
  await expect(name).toHaveValue('Browser fixture farmer')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(393)
  await form.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('Farmer profile saved.')).toBeVisible()
  expect(writes).toEqual([{
    full_name: 'Browser fixture farmer', preferred_language: 'en', phone: '+91 99999 00000',
    state: null, district: null, years_farming: null,
  }])
  await page.getByRole('button', { name: 'Edit farmer profile' }).click()
  await expect(name).toHaveValue('Browser fixture farmer')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('Browser fixture farmer')).toBeVisible()
  expect(writes).toHaveLength(1)
})

test('account links and profile layout stay usable across themes and viewport widths', async ({ page }) => {
  await mockBrowserSession(page, true)
  const requests: string[] = []
  const identity = { uid: 'browser-fixture', email: 'demo@example.test', email_verified: true }
  const data = { '/api/v1/auth/me': identity, '/api/v1/profile': sampleFarmer, '/api/v1/farm': sampleFarm }
  for (const [path, value] of Object.entries(data)) {
    await page.route(apiOrigin + path, (route) => {
      expect(route.request().headers().authorization).toBe('Bearer browser.fixture.token')
      requests.push(path)
      return route.fulfill({ headers: { 'access-control-allow-origin': devOrigin }, json: value })
    })
  }

  await page.goto('/account')
  await expect(page.getByText('demo@example.test')).toBeVisible()
  await expect(page.getByText('Verified', { exact: true })).toBeVisible()
  const account = page.getByRole('main', { name: 'Account' })
  await account.getByRole('link', { name: 'Farmer profile' }).click()
  await expect(page.getByText(sampleFarmer.full_name)).toBeVisible()
  await page.getByRole('link', { name: 'Farm profile', exact: true }).click()
  await page.getByRole('button', { name: 'Edit farm profile' }).click()
  const name = page.getByRole('textbox', { name: 'Farm name' })
  await name.fill('Fixture draft survives theme changes')
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const layout = () => page.locator('main .profile-workspace section, main form, main h1').evaluateAll((nodes) => nodes.flatMap((node) => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return [x, y + scrollY, width, height]
  }))

  for (const width of [320, 393, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await setAppearance(theme, 'light')
    const light = await layout()
    await setAppearance(theme, 'dark')
    const dark = await layout()
    expect(Math.max(...light.map((value, index) => Math.abs(value - dark[index])))).toBeLessThanOrEqual(0.6)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await expect(name).toHaveValue('Fixture draft survives theme changes')
  }

  expect(requests.toSorted()).toEqual(['/api/v1/auth/me', '/api/v1/farm', '/api/v1/profile', '/api/v1/profile'])
  await clickWorkspaceControl(page.getByRole('button', { name: 'Sign out' }))
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByText('Fixture draft survives theme changes')).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('saved farm weather requires selection and clears on sign-out', async ({ page }) => {
  await mockBrowserSession(page, true)
  const headers = { 'access-control-allow-origin': devOrigin }
  const requests: string[] = []
  await page.route(apiOrigin + '/api/v1/farm', (route) => {
    expect(route.request().headers().authorization).toBe('Bearer browser.fixture.token')
    requests.push('farm')
    return route.fulfill({ headers, json: sampleFarm })
  })
  await page.route(apiOrigin + '/api/v1/weather/forecast?*', (route) => {
    expect(route.request().headers()).not.toHaveProperty('authorization')
    const query = new URL(route.request().url()).searchParams
    const coordinates = { latitude: Number(query.get('latitude')), longitude: Number(query.get('longitude')) }
    expect(coordinates).toEqual(sampleFarm.coordinates)
    requests.push('forecast')
    return route.fulfill({ headers, json: forecastFixture(coordinates) })
  })
  await page.route(apiOrigin + '/api/v1/weather/advisories?*', (route) => {
    expect(route.request().headers()).not.toHaveProperty('authorization')
    const query = new URL(route.request().url()).searchParams
    const coordinates = { latitude: Number(query.get('latitude')), longitude: Number(query.get('longitude')) }
    expect(coordinates).toEqual(sampleFarm.coordinates)
    requests.push('advisories')
    return route.fulfill({ headers, json: advisoryFixture(coordinates) })
  })
  await page.route(apiOrigin + '/api/v1/weather/intelligence?*', (route) => {
    expect(route.request().headers()).not.toHaveProperty('authorization')
    const url = new URL(route.request().url())
    const coordinates = { latitude: Number(url.searchParams.get('latitude')), longitude: Number(url.searchParams.get('longitude')) }
    expect(coordinates).toEqual(sampleFarm.coordinates)
    const selection = intelligenceSelection(url)
    requests.push(selection.crop ? 'selected crop' : 'intelligence')
    return route.fulfill({ headers, json: intelligenceFixture(coordinates, selection) })
  })

  await page.goto('/weather')
  const saved = page.getByRole('button', { name: 'Use saved farm location' })
  await expect(saved).toBeVisible()
  expect(requests).toEqual(['farm'])
  await saved.click()
  const current = page.getByRole('region', { name: /^(Current conditions|Last retrieved conditions)$/ })
  await expect(current).toContainText('Demo Village')
  const advisories = page.getByRole('region', { name: 'Smart Farming Advisories' })
  await expect(advisories.getByRole('heading', { name: 'Irrigation' })).toBeVisible()
  await setAppearance(page.getByRole('switch', { name: 'Dark mode' }), 'dark')
  await expect(current).toContainText('Demo Village')
  const intelligence = page.getByRole('region', { name: 'Weather planning and risks' })
  await expect(intelligence.getByRole('heading', { name: 'Strong wind or gusts' })).toBeVisible()
  expect(requests.slice().sort()).toEqual(['advisories', 'farm', 'forecast', 'intelligence'])
  await intelligence.getByText('Crop-specific weather guidance').click()
  await intelligence.getByRole('combobox', { name: 'Use a crop from my farm' }).selectOption('rice')
  await expect(intelligence.getByRole('combobox', { name: 'Crop', exact: true })).toHaveValue('rice')
  await expect.poll(() => requests.filter((entry) => entry === 'selected crop')).toHaveLength(1)
  await clickWorkspaceControl(page.getByRole('button', { name: 'Sign out' }))
  await expect(page).toHaveURL(/\/weather$/)
  await expect(saved).toHaveCount(0)
  await expect(current).toHaveCount(0)
  await expect(advisories).toHaveCount(0)
  await expect(intelligence).toHaveCount(0)
  await expect(page.getByText(/Demo Village|Demo Greenfield Farm/)).toHaveCount(0)
  await expect(page.getByRole('searchbox', { name: /Search Indian places/ })).toBeVisible()
})
