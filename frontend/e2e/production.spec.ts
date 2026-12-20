import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { glassTextContrast } from './componentChecks'
import { dashboard, expect, expectRegistry, modules, readiness, test, setAppearance } from './fixtures'
import { frontendDirectory, previewApi } from './servers'
import { marketStatusFixture } from '../tests/fixtures/market'
import { blockedStatus } from '../tests/fixtures/marketAdvanced'

const execute = promisify(execFile)
const observed: Record<string, unknown> = {
  '/health/ready': { status: 'ready' },
  '/api/v1/modules': { modules, total_planned_features: 64 },
  '/api/v1/schemes/catalog': { catalog_version: 'fixture-v1', items: [], total: 0, limit: 2, offset: 0 },
  ...Object.fromEntries(modules.map((module) => [`/api/v1/${module.id}/status`, module])),
}

test.beforeEach(async ({ page, baseURL }) => {
  // The reserved HTTPS host never receives a real network request.
  await page.route(`${previewApi}/**`, async (route) => {
    const { pathname } = new URL(route.request().url())
    expect(observed[pathname], `Production requested an unexpected path: ${pathname}`).toBeDefined()
    await route.fulfill({ json: observed[pathname], headers: { 'access-control-allow-origin': baseURL ?? '' } })
  })
})

test('production refuses missing and insecure API URLs', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'futurecrop-invalid-build-'))
  try {
    for (const [url, message] of [['', /VITE_API_BASE_URL is required/], ['http://127.0.0.1:48001', /VITE_API_BASE_URL must use HTTPS/]] as const) {
      await expect(execute(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', temporary], {
        cwd: frontendDirectory, env: { ...process.env, NODE_ENV: 'production', VITE_API_BASE_URL: url }, timeout: 15_000,
      })).rejects.toThrow(message)
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
})

test('the built SPA shows fixture data and can refresh a nested route', async ({ page }) => {
  const discovery = page.waitForResponse(previewApi + '/api/v1/modules')
  await page.goto('/')
  await expect(readiness(page)).toHaveText('Backend ready')
  await expectRegistry(page)
  expect((await discovery).status()).toBe(200)
  await expect(dashboard(page).getByRole('link', { name: 'Crop Intelligence' })).toHaveAttribute('href', '/crop')
  await dashboard(page).getByRole('link', { name: 'AgriWeather Intelligence' }).click()
  await expect(page.getByRole('main')).toContainText('Module information loaded.')
  await page.reload()
  await expect(page.getByRole('main', { name: 'AgriWeather Intelligence' })).toContainText('Module information loaded.')
})

test('production does not expose the development showcase', async ({ page }) => {
  await page.goto('/dev/design-system')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use sample label' })).toBeHidden()
})

test('production Market shows partial availability and withholds restricted history and predictions', async ({ page, baseURL }) => {
  const paths: string[] = []
  await page.route(previewApi + '/api/v1/market/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    paths.push(pathname)
    const headers = { 'access-control-allow-origin': baseURL ?? '' }
    if (pathname.endsWith('/data/status')) return route.fulfill({ headers, json: {
      ...marketStatusFixture, provider: 'unconfigured', snapshot: null, snapshot_state: 'production_blocked',
    } })
    if (pathname.endsWith('/forecast/status')) return route.fulfill({ headers, json: blockedStatus })
    if (pathname.endsWith('/filters') || pathname.endsWith('/prices/latest')) return route.fulfill({ headers, status: 503 })
    return route.fallback()
  })
  await page.goto('/market')
  await expect(page.getByText('Module information loaded.', { exact: true })).toHaveCount(1)
  await expect(page.getByText('Public historical data unavailable', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Market Insights' })).toContainText('Market evidence is unavailable')
  expect(paths.some((path) => /\/(forecast|series|seasonality|prices\/history)$/.test(path))).toBe(false)
})

test('the built Dashboard ships local artwork and an opaque registry glass fallback', async ({ page }, testInfo) => {
  let queries = 0
  const artwork = page.waitForResponse('**/assets/field-orbit-*.svg')
  await page.goto('/')
  expect((await artwork).ok()).toBe(true)
  await expectRegistry(page)
  const glass = page.locator('.registry-glass')
  const rect = () => glass.evaluate(async (card) => {
    await document.fonts.ready
    const { x, y, width, height } = card.getBoundingClientRect()
    return [x, y, width, height]
  })
  const supported = await rect()
  await page.route('**/assets/index-*.css', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(/@supports\s*[^{}]*backdrop-filter[^{}]*\{/gu, () => {
      queries++
      return '@supports (futurecrop-unsupported-property: none) {'
    })
    await route.fulfill({ response, body })
  })
  await page.reload()
  expect(queries).toBeGreaterThanOrEqual(1)
  await expectRegistry(page)
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const measurements: Record<string, number> = {}
  for (const [appearance, background] of Object.entries({ light: 'rgb(255, 255, 255)', dark: 'rgb(22, 56, 46)' })) {
    await setAppearance(theme, appearance)
    await expect(glass).toHaveCSS('backdrop-filter', 'none')
    await expect(glass).toHaveCSS('background-color', background)
    await expect(glass).toHaveCSS('border-top-width', '1px')
    await expectRegistry(page)
    expect(await rect()).toEqual(supported)
    const contrast = Math.min(...await glassTextContrast(glass, 'p, dt, dd', true))
    expect(contrast).toBeGreaterThanOrEqual(4.5)
    measurements[appearance] = contrast
  }
  await dashboard(page).getByRole('button', { name: 'Explore modules' }).click()
  await expect(dashboard(page).getByRole('heading', { name: 'Modules' })).toBeFocused()
  await dashboard(page).getByRole('link', { name: 'AgriWeather Intelligence' }).click()
  await expect(page.getByRole('main', { name: 'AgriWeather Intelligence' })).toContainText('Module information loaded.')
  await testInfo.attach('registry-fallback-contrast', { body: JSON.stringify(measurements), contentType: 'application/json' })
})

test('same-origin bootstrap applies the saved theme and paints its canvas before the app module loads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.addInitScript(() => localStorage.setItem('futurecrop.theme', 'dark'))
  await page.route('**/weather', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: {
      ...response.headers(),
      'content-security-policy': "script-src 'self'; style-src 'self'; font-src 'self'",
    } })
  })
  const gate = Promise.withResolvers<void>()
  await page.route('**/assets/index-*.js', async (route) => {
    await gate.promise
    await route.continue()
  })
  const bootstrap = page.waitForResponse('**/theme-init.js')
  try {
    await page.goto('/weather', { waitUntil: 'commit' })
    const response = await bootstrap
    expect(response.ok()).toBe(true)
    expect(response.headers()['content-type']).toMatch(/javascript/)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(7, 23, 19)')
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
    await expect(page.locator('#root')).toBeEmpty()
  } finally {
    gate.resolve()
  }
  await expect(page.getByRole('main', { name: 'AgriWeather Intelligence' })).toContainText('Module information loaded.')
  await expect(page.getByRole('switch', { name: 'Dark mode' })).toBeChecked()
  const favicon = await page.request.get('/favicon.svg')
  expect(favicon.ok()).toBe(true)
  expect(favicon.headers()['content-type']).toContain('image/svg+xml')
  expect(await favicon.text()).toContain('viewBox="0 0 48 48"')
})
