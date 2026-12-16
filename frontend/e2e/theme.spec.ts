import type { Locator } from '@playwright/test'
import { dashboard, expect, expectRegistry, modulePath, readiness, readinessPath, registryPath, schemeCatalogPath, test, setAppearance } from './fixtures'
import { apiOrigin, devOrigin } from './servers'
import { mockBrowserSession } from './profileFixtures'

test('System follows the browser, and both explicit settings persist and override it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' })
  await mockBrowserSession(page, true)
  await page.route(apiOrigin + '/api/v1/auth/me', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': devOrigin },
    json: { uid: 'browser-fixture', email: null, email_verified: false },
  }))
  await page.goto('/')
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-theme-preference', 'system')
  await expect(theme).toBeChecked()
  const indicator = theme.locator('.theme-toggle-indicator')
  await expect(indicator).toHaveCSS('transition-duration', '0.25s')
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveAttribute('data-theme', 'light')
  await expect(theme).not.toBeChecked()
  await expect.poll(async () => (await indicator.boundingBox())!.x - (await theme.boundingBox())!.x).toBeLessThan(10)
  const lightX = (await indicator.boundingBox())!.x
  await theme.click()
  await expect.poll(async () => (await indicator.boundingBox())!.x - lightX).toBeGreaterThan(30)
  await page.reload()
  await expect(root).toHaveAttribute('data-theme-preference', 'dark')
  await expect(theme).toBeChecked()
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await page.emulateMedia({ colorScheme: 'dark' })
  await theme.focus()
  await expect(theme).toBeFocused()
  await theme.press('Space')
  await expect(theme).not.toBeChecked()
  await expect(theme).toHaveCSS('outline-style', 'solid')
  await expect(root).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme-preference', 'light')
  await expect(root).toHaveCSS('color-scheme', 'light')
  await page.getByRole('link', { name: 'Account' }).click()
  const system = page.getByRole('button', { name: 'Use system appearance' })
  await expect(system).toHaveAttribute('aria-pressed', 'false')
  await system.click()
  await expect(system).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme-preference', 'system')
  await expect(root).toHaveCSS('color-scheme', 'dark')
})

test('invalid and unavailable preference storage keep direct routes usable', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() => {
    if (location.search === '?storage=blocked') {
      Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('Storage blocked for this test', 'SecurityError') } })
    } else {
      localStorage.setItem('futurecrop.theme', 'invalid-test-preference')
    }
  })
  const root = page.locator('html')
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  for (const mode of ['invalid', 'blocked']) {
    await page.goto(`/weather?storage=${mode}`)
    await expect(root).toHaveAttribute('data-theme-preference', 'system')
    await expect(root).toHaveAttribute('data-theme', 'dark')
    await expect(page.getByRole('main', { name: 'AgriWeather Intelligence' })).toContainText('23 planned features')
    await setAppearance(theme, 'light')
    await expect(root).toHaveAttribute('data-theme', 'light')
    await expect(page).toHaveURL(new RegExp(`/weather\\?storage=${mode}$`))
  }
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(root).toHaveAttribute('data-theme-preference', 'system')
  await expect(theme).toBeChecked()
})

test('Light and Dark preserve Dashboard geometry, scroll, module status and API requests', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  const requests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin === apiOrigin) requests.push(url.pathname)
  })
  await page.goto('/')
  await expect(readiness(page)).toHaveText('Backend foundation ready')
  await expectRegistry(page)
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const measure = () => dashboard(page).evaluate(async (main) => {
    await document.fonts.ready
    const surfaces = [main, ...document.querySelectorAll('header, aside'), ...main.querySelectorAll('section, a[href]')]
    return surfaces.map((element) => element.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number })
  })
  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 450 })
    await setAppearance(theme, 'light')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.evaluate(() => window.scrollTo(0, 125))
    const scroll = await page.evaluate(() => window.scrollY)
    expect(scroll).toBeGreaterThan(0)
    const before = await measure()
    await setAppearance(theme, 'dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const after = await measure()
    expect(after).toHaveLength(before.length)
    for (const [index, box] of after.entries()) {
      for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(box[key] - before[index][key])).toBeLessThan(0.6)
    }
    expect(await page.evaluate(() => ({ y: window.scrollY, overflow: document.documentElement.scrollWidth > innerWidth }))).toEqual({ y: scroll, overflow: false })
    await expectRegistry(page)
  }
  expect(requests.sort()).toEqual([readinessPath, registryPath, schemeCatalogPath].sort())
  const weatherMetadata = page.waitForResponse(apiOrigin + modulePath('weather'))
  await dashboard(page).getByRole('link', { name: 'AgriWeather Intelligence' }).click()
  expect((await weatherMetadata).ok()).toBe(true)
  const weather = page.getByRole('main', { name: 'AgriWeather Intelligence' })
  await expect(weather).toContainText('23 planned features')
  await setAppearance(theme, 'light')
  await expect(page).toHaveURL(/\/weather$/)
  await expect(weather).toContainText('23 planned features')
  expect(requests.sort()).toEqual([readinessPath, registryPath, schemeCatalogPath, modulePath('weather')].sort())
})

test('the showcase retains the draft and density, loads local type, and honors reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
  const paths: string[] = []
  page.on('request', (request) => paths.push(new URL(request.url()).origin))
  await page.goto('/dev/design-system')
  const draft = page.getByRole('textbox', { name: 'Preview label' })
  const density = page.getByRole('combobox', { name: 'Display density' })
  await draft.fill('A retained preview')
  await density.selectOption('compact')
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  await setAppearance(theme, 'dark')
  await expect(draft).toHaveValue('A retained preview')
  await expect(density).toHaveValue('compact')
  await expect(page.locator('.brand-mark')).toHaveCSS('transition-duration', '0s')
  await expect(theme.locator('.theme-toggle-indicator')).toHaveCSS('transition-duration', '0s')
  await page.getByRole('button', { name: 'Apply preview' }).click()
  await expect(page.getByRole('heading', { name: 'A retained preview' })).toBeVisible()
  const fontSamples = [['700 18px Manrope', 'FutureCrop'], ['400 16px Inter', 'Body'], ['400 16px "Noto Sans Devanagari"', 'खेती ₹']]
  expect(await page.evaluate((samples) => Promise.all(samples.map(async ([font, text]) =>
    (await document.fonts.load(font, text)).some((face) => face.status === 'loaded'))), fontSamples)).toEqual([true, true, true])
  await page.setViewportSize({ width: 320, height: 400 })
  await page.route('**/*.woff2', (route) => route.abort('failed'))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Design tokens' })).toBeVisible()
  expect(await page.evaluate(async (samples) => {
    const results = await Promise.allSettled(samples.map(([font, text]) => document.fonts.load(font, text)))
    return results.map((result) => result.status)
  }, fontSamples)).toEqual(['rejected', 'rejected', 'rejected'])
  for (const text of ['Body text for instructions and explanations.', 'खेती के लिए सही जानकारी', '₹ ०१२३४५६७८९']) {
    const sample = page.getByText(text, { exact: true })
    await expect(sample).toBeVisible()
    expect((await sample.boundingBox())?.width).toBeLessThanOrEqual(320)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  expect(paths).not.toContain(apiOrigin)
})

async function renderedContrast(locator: Locator, part: 'text' | 'placeholder' | 'border' | 'focus' = 'text') {
  return locator.evaluate((element, part) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    const style = getComputedStyle(element)
    const backgrounds: string[] = []
    let current = part === 'text' || part === 'placeholder' ? element : element.parentElement
    while (current) {
      backgrounds.unshift(getComputedStyle(current).backgroundColor)
      current = current.parentElement
    }
    const paint = (color: string) => {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
    }
    const luminance = () => {
      const rgb = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
    }
    paint('white')
    backgrounds.forEach(paint)
    const background = luminance()
    if (part === 'placeholder') context.globalAlpha = Number(getComputedStyle(element, '::placeholder').opacity)
    paint(part === 'placeholder' ? getComputedStyle(element, '::placeholder').color
      : part === 'text' ? style.color : part === 'border' ? style.borderTopColor : style.outlineColor)
    const foreground = luminance()
    return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05)
  }, part)
}

test('normal text, control boundaries and focus meet measured contrast in both themes', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
  await page.goto('/')
  await expectRegistry(page)
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const measurements: Record<string, number> = {}
  async function measure(key: string, locator: Locator, target: number, part?: 'placeholder' | 'border' | 'focus') {
    const value = await renderedContrast(locator, part)
    measurements[key] = Number(value.toFixed(3))
    expect.soft(value, key).toBeGreaterThanOrEqual(target)
  }

  for (const appearance of ['light', 'dark']) {
    await setAppearance(theme, appearance)
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance)
    await measure(`${appearance} module text`, dashboard(page).getByRole('heading', { name: 'Modules' }), 4.5)
    await measure(`${appearance} muted text on panel`, dashboard(page).getByText('Registered modules', { exact: true }), 4.5)
    const navigation = page.getByRole('navigation', { name: 'Primary navigation' })
    await measure(`${appearance} navigation`, navigation.getByRole('link', { name: 'Crop Intelligence' }), 4.5)
    await measure(`${appearance} active navigation`, navigation.getByRole('link', { name: 'Dashboard' }), 4.5)
    await measure(`${appearance} readiness badge`, readiness(page).getByText('Backend foundation ready'), 4.5)
    await measure(`${appearance} theme selector text`, theme, 4.5)
    await measure(`${appearance} theme selector border`, theme, 3, 'border')
    await theme.focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await theme.focus()
    await expect(theme).toHaveCSS('outline-style', 'solid')
    await measure(`${appearance} theme selector focus`, theme, 3, 'focus')
  }

  await page.goto('/dev/design-system')
  const input = page.getByRole('textbox', { name: 'Preview label' })
  const apply = page.getByRole('button', { name: 'Apply preview' })
  await apply.click()
  const error = page.getByText('Enter a preview label.', { exact: true })
  await expect(error).toBeVisible()
  for (const appearance of ['light', 'dark']) {
    await setAppearance(theme, appearance)
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance)
    const primary = page.getByRole('button', { name: 'Primary', exact: true })
    await measure(`${appearance} primary button`, primary, 4.5)
    await page.keyboard.press('Tab')
    await primary.focus()
    await expect(primary).toHaveCSS('outline-style', 'solid')
    await measure(`${appearance} primary button focus`, primary, 3, 'focus')
    const secondary = page.getByRole('button', { name: 'Secondary', exact: true })
    await measure(`${appearance} secondary button`, secondary, 4.5)
    await secondary.hover()
    await measure(`${appearance} secondary button hover`, secondary, 4.5)
    await page.mouse.move(1, 1)
    await measure(`${appearance} muted text on elevated surface`, page.getByText('Muted text for supporting details.'), 4.5)
    await measure(`${appearance} input text`, input, 4.5)
    await measure(`${appearance} input placeholder`, input, 4.5, 'placeholder')
    await measure(`${appearance} invalid input border`, input, 3, 'border')
    await measure(`${appearance} validation error`, error, 4.5)
    const density = page.getByRole('combobox', { name: 'Display density' })
    await measure(`${appearance} native select text`, density, 4.5)
    await measure(`${appearance} native select boundary`, density, 3, 'border')
    await measure(`${appearance} empty state text`, page.getByText('Try a sample label in the form controls above.'), 4.5)
    for (const badge of ['Neutral', 'Success', 'Warning', 'Error', 'Information']) {
      await measure(`${appearance} ${badge} badge`, page.getByRole('listitem').getByText(badge, { exact: true }), 4.5)
    }
    for (const [variant, label] of Object.entries({ info: 'A note about the current view.', success: 'An action completed.', warning: 'Review before continuing.', error: 'Check the required input.' })) {
      await measure(`${appearance} ${variant} alert`, page.getByText(label, { exact: true }), 4.5)
    }
  }
  await page.route(apiOrigin + registryPath, (route) => route.abort('failed'))
  await page.goto('/')
  const unavailable = page.getByRole('status').filter({ hasText: 'Live module metadata unavailable' })
  for (const appearance of ['light', 'dark']) {
    await setAppearance(theme, appearance)
    await expect(unavailable).toContainText('The backend could not be reached.')
    await measure(`${appearance} API error`, unavailable.getByText('The backend could not be reached. Check the connection and try again.'), 4.5)
    await measure(`${appearance} retry label`, page.getByRole('button', { name: 'Retry module discovery' }), 4.5)
    await measure(`${appearance} retry boundary`, page.getByRole('button', { name: 'Retry module discovery' }), 3, 'border')
  }
  await testInfo.attach('rendered-contrast', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' })
})
