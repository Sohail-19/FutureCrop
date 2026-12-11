import { glassTextContrast } from './componentChecks'
import { dashboard, expect, expectRegistry, readiness, readinessPath, registryPath, test } from './fixtures'
import { apiOrigin } from './servers'

const cardPaths = ['/weather', '/crop', '/market', '/schemes', '/assistant']

test('the Dashboard uses Weather-first order and balanced theme-invariant bento rows', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const requests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin === apiOrigin) requests.push(url.pathname)
  })
  await page.goto('/')
  await expectRegistry(page)
  await expect(readiness(page)).toHaveText('Backend foundation ready')
  const cards = dashboard(page).getByRole('link')
  await expect(cards).toHaveCount(5)
  expect(await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(cardPaths)
  const theme = page.getByRole('combobox', { name: 'Theme' })
  const heroArt = page.locator('.dashboard-hero-art img')
  await heroArt.evaluate((node: HTMLImageElement) => node.decode())
  const lightArt = await heroArt.screenshot()
  await theme.selectOption('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect((await heroArt.screenshot()).equals(lightArt)).toBe(false)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const layout = page.getByRole('banner').or(page.locator('.dashboard-hero-copy, .dashboard-hero-art, .registry-glass, .module-link'))
  const bounds = () => layout.evaluateAll((nodes) => nodes.map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return { x, y: y + scrollY, width, height }
  }))
  for (const width of [320, 393, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await theme.selectOption('light')
    const light = await bounds()
    await theme.selectOption('dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const dark = await bounds()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    for (const [i, rect] of dark.entries()) {
      for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(rect[key] - light[i][key])).toBeLessThan(0.6)
    }
    expect((await heroArt.boundingBox())?.height).toBeGreaterThanOrEqual(144)
    const [weather, crop, market, schemes, assistant] = light.slice(-5)
    if (width >= 768) {
      expect(weather.width).toBeGreaterThan(1.9 * crop.width)
      expect(crop.y).toBe(market.y)
      expect(schemes.y).toBe(assistant.y)
      expect(crop.height).toBe(market.height)
      expect(schemes.height).toBe(assistant.height)
    } else {
      expect(crop.y).toBeGreaterThan(weather.y)
      expect(market.y).toBeGreaterThan(crop.y)
      expect(schemes.y).toBeGreaterThan(market.y)
      expect(assistant.y).toBeGreaterThan(schemes.y)
    }
  }
  const nav = page.getByRole('navigation', { name: 'Primary navigation' })
  expect(await nav.getByRole('link').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(['/', ...cardPaths])
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const opener = page.getByRole('button', { name: 'Open navigation' })
  await opener.click()
  const drawer = page.getByRole('dialog', { name: 'Navigation' })
  const discreteMotion = await page.evaluate(() => CSS.supports('transition-behavior: allow-discrete'))
  if (discreteMotion) await expect(drawer).toHaveCSS('transition-duration', '0.25s, 0.25s, 0.25s, 0.25s')
  else await expect(drawer).toHaveCSS('transition-duration', '0s')
  await expect(drawer.getByRole('button', { name: 'Close navigation' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await expect(opener).toBeFocused()
  expect(requests.sort()).toEqual([readinessPath, registryPath].sort())
})

test('workspace text meets composited contrast in both themes', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expectRegistry(page)
  await expect(readiness(page)).toHaveText('Backend foundation ready')
  const theme = page.getByRole('combobox', { name: 'Theme' })
  const measurements: Record<string, unknown> = {}
  for (const appearance of ['light', 'dark']) {
    await theme.selectOption(appearance)
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance)
    const hero = await glassTextContrast(page.locator('.dashboard-hero-copy'), 'h1, .dashboard-hero-emphasis, .dashboard-hero-description')
    const registry = await glassTextContrast(page.locator('.registry-glass'), 'p, dt, dd')
    const module = await glassTextContrast(page.locator('.module-link[data-domain="weather"] .module-card-content'), 'h3, p, #weather-count')
    const navigation = await glassTextContrast(page.locator('.workspace-sidebar'), 'aside nav a[href="/"], aside nav a[href="/crop"]', true)
    const status = await glassTextContrast(readiness(page), 'header [role="status"] > span', true)
    expect(hero).toHaveLength(3)
    expect(registry).toHaveLength(6)
    expect(module).toHaveLength(3)
    expect(navigation).toHaveLength(2)
    expect(status).toHaveLength(1)
    for (const ratio of [...hero, ...registry, ...module, ...navigation, ...status]) {
      expect(Number.isFinite(ratio)).toBe(true)
      expect(ratio).toBeGreaterThanOrEqual(4.5)
    }
    measurements[appearance] = { hero, registry, module, navigation, status }
  }
  await testInfo.attach('workspace-contrast', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' })
})
