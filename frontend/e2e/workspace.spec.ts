import { glassTextContrast } from './componentChecks'
import { dashboard, expect, expectRegistry, readiness, readinessPath, registryPath, schemeCatalogPath, test, setAppearance } from './fixtures'
import { apiOrigin } from './servers'

const cardPaths = ['/weather', '/crop', '/market', '/schemes', '/assistant']

test('the Dashboard uses Weather-first order and balanced theme-invariant bento rows', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const requests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin === apiOrigin) requests.push(url.pathname)
  })
  await page.goto('/')
  await expectRegistry(page)
  await expect(readiness(page)).toHaveText('Backend foundation ready')
  const cards = dashboard(page).locator('.module-link')
  await expect(cards).toHaveCount(5)
  expect(await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(cardPaths)
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const heroArt = page.locator('.dashboard-hero-art img')
  await heroArt.evaluate((node: HTMLImageElement) => node.decode())
  const lightArt = await heroArt.screenshot()
  await setAppearance(theme, 'dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect((await heroArt.screenshot()).equals(lightArt)).toBe(false)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const layout = page.locator('header, .workspace-sidebar, .dashboard-hero, .dashboard-hero-title, .dashboard-hero-art, .registry-glass, .module-bento > li')
  const bounds = () => layout.evaluateAll((nodes) => nodes.map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return { x, y: y + scrollY, width, height }
  }))
  const geometry = []
  for (const width of [320, 393, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => window.scrollTo(0, 0))
    await setAppearance(theme, 'light')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    const light = await bounds()
    await setAppearance(theme, 'dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const dark = await bounds()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const difference = Math.max(...dark.flatMap((rect, i) =>
      (['x', 'y', 'width', 'height'] as const).map((key) => Math.abs(rect[key] - light[i][key]))))
    expect(difference).toBeLessThan(0.6)
    const blur = width < 768 ? 8 : width < 1024 ? 12 : 16
    await expect(page.locator('.registry-glass')).toHaveCSS('backdrop-filter', `blur(${blur}px)`)
    expect((await heroArt.boundingBox())?.height).toBeGreaterThanOrEqual(width < 768 ? 87.5 : 111.5)
    const heading = await page.locator('.dashboard-hero-title').evaluate((node) => {
      const rect = node.getBoundingClientRect()
      return Math.round(rect.height / parseFloat(getComputedStyle(node).lineHeight))
    })
    const hero = (await page.locator('.dashboard-hero').boundingBox())!.height
    const modulesTop = (await page.locator('#module-list-title').boundingBox())!.y
    geometry.push({ width, difference, headingLines: heading, heroHeight: hero, modulesTop })
    if (width === 1440) {
      expect(heading).toBeLessThanOrEqual(2)
      expect(modulesTop).toBeLessThan(680)
      await expect(page.locator('.sidebar-field')).toBeVisible()
    }
    const [weather, crop, market, schemes, assistant] = light.slice(-6, -1)
    if (width >= 768) {
      expect(weather.width).toBeGreaterThan(1.9 * crop.width)
      expect(crop.y).toBe(market.y)
      expect(schemes.y).toBe(assistant.y)
      expect(schemes.y).toBeGreaterThan(Math.max(crop.y + crop.height, market.y + market.height))
    } else {
      expect(crop.y).toBeGreaterThan(weather.y)
      expect(market.y).toBeGreaterThan(crop.y)
      expect(schemes.y).toBeGreaterThan(market.y)
      expect(assistant.y).toBeGreaterThan(schemes.y)
    }
  }
  await testInfo.attach('workspace-geometry', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' })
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
  expect(requests.sort()).toEqual([readinessPath, registryPath, schemeCatalogPath].sort())
})

test('workspace text meets composited contrast in both themes', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expectRegistry(page)
  await expect(readiness(page)).toHaveText('Backend foundation ready')
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const measurements: Record<string, unknown> = {}
  for (const appearance of ['light', 'dark']) {
    await setAppearance(theme, appearance)
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance)
    const hero = await glassTextContrast(page.locator('.dashboard-hero-copy'), 'h1, .dashboard-hero-emphasis, .dashboard-hero-description, .dashboard-hero-action > span', true)
    const registry = await glassTextContrast(page.locator('.registry-glass'), 'p, dt, dd')
    const modules = await glassTextContrast(page.locator('.module-bento'), 'h3, .module-action', true)
    const navigation = await glassTextContrast(page.locator('.workspace-sidebar'), 'aside nav a[href="/"], aside nav a[href="/crop"]', true)
    const status = await glassTextContrast(readiness(page), 'header [role="status"] > span', true)
    const header = await glassTextContrast(page.getByRole('banner'), 'header p', true)
    expect(hero).toHaveLength(4)
    expect(registry).toHaveLength(6)
    expect(modules).toHaveLength(10)
    expect(navigation).toHaveLength(2)
    expect(status).toHaveLength(1)
    expect(header).toHaveLength(2)
    for (const ratio of [...hero, ...registry, ...modules, ...navigation, ...status, ...header]) {
      expect(Number.isFinite(ratio)).toBe(true)
      expect(ratio).toBeGreaterThanOrEqual(4.5)
    }
    measurements[appearance] = { hero, registry, modules, navigation, status, header }
  }
  await testInfo.attach('workspace-contrast', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' })
})
