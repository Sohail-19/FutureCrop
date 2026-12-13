import { expectShowcaseGeometry, glassTextContrast } from './componentChecks'
import { expect, test, setAppearance } from './fixtures'
import { apiOrigin } from './servers'

test('showcase preserves Light and Dark geometry, state and requests at the approved widths', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).origin === apiOrigin) requests.push(request.url())
  })
  await expectShowcaseGeometry(page, [320, 393, 768, 1024, 1440])
  expect(requests).toEqual([])
})

test('component motion is bounded and reduced motion keeps loading content visible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/dev/design-system')
  const primary = page.getByRole('button', { name: 'Primary', exact: true })
  const staticCard = page.locator('.glass-surface')
  const link = page.getByRole('link', { name: 'Go to form controls' })
  const spinner = page.getByRole('status').filter({ hasText: 'Loading example' }).locator('.spinner-mark')
  const skeleton = page.locator('.skeleton-shimmer').first()
  const shimmer = () => skeleton.evaluate((shape) => getComputedStyle(shape, '::after').animationName)
  await expect(primary).toHaveCSS('transition-duration', '0.15s, 0.15s, 0.15s, 0.15s, 0.15s')
  await expect(link).toHaveCSS('transition-duration', '0.18s, 0.18s, 0.18s, 0.18s')
  await expect(page.locator('.brand-mark')).toHaveCSS('transition-duration', '0.35s')
  await expect(spinner).toHaveCSS('animation-duration', '0.9s')
  await expect.poll(shimmer).toBe('skeleton-sweep')
  await staticCard.hover()
  await expect(staticCard).toHaveCSS('cursor', 'auto')
  await expect(staticCard).toHaveCSS('transform', 'none')
  await link.hover()
  await expect.poll(() => link.evaluate((element) => {
    const transform = getComputedStyle(element).transform
    return transform === 'none' ? 0 : new DOMMatrix(transform).m42
  })).toBe(-2)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(link).toHaveCSS('transform', 'none')
  await expect(primary).toHaveCSS('transition-duration', '0s')
  await expect(page.locator('.brand-mark')).toHaveCSS('transition-duration', '0s')
  await expect(spinner).toHaveCSS('animation-name', 'none')
  await expect.poll(shimmer).toBe('none')
  await expect(page.getByText('Loading example')).toBeVisible()
  await expect(skeleton).toBeVisible()
  await expect(page.getByText('Reduced motion is on. Loading indicators stay visible.')).toBeVisible()
  await primary.focus()
  await primary.press('Enter')
  await expect(page.getByText('Primary button activated.')).toBeVisible()
})

test('glass has readable composited text and the unsupported-filter branch stays usable', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/dev/design-system')
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const card = page.locator('.glass-surface')
  const measurements: Record<string, unknown> = {}
  const sizes: Record<string, { width: number; height: number }> = {}
  await expect(card).toHaveCSS('backdrop-filter', 'blur(16px)')
  for (const appearance of ['light', 'dark']) {
    await setAppearance(theme, appearance)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await expect(card).toHaveCSS('background-color', /rgba\(/)
    const box = (await card.boundingBox())!
    sizes[appearance] = { width: box.width, height: box.height }
    const ratios = await glassTextContrast(card)
    expect(ratios).toHaveLength(2)
    for (const ratio of ratios) {
      expect(Number.isFinite(ratio)).toBe(true)
      expect(ratio).toBeGreaterThanOrEqual(4.5)
    }
    measurements[`${appearance} composited`] = ratios
  }

  let disabledQueries = 0
  await page.route('**/src/index.css*', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(/@supports\s+[^{}]*backdrop-filter[^{}]*\{/gu, () => {
      disabledQueries++
      return '@supports (futurecrop-unsupported-property: none) {'
    })
    await route.fulfill({ response, body })
  })
  await page.reload()
  await expect(card).toHaveCSS('backdrop-filter', 'none')
  expect(disabledQueries).toBe(1)
  for (const [appearance, solid] of Object.entries({ light: 'rgb(255, 255, 255)', dark: 'rgb(22, 56, 46)' })) {
    await setAppearance(theme, appearance)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await expect(card).toHaveCSS('background-color', solid)
    await expect(card).toHaveCSS('border-top-style', 'solid')
    await expect(card).toHaveCSS('border-top-width', '1px')
    const box = (await card.boundingBox())!
    expect({ width: box.width, height: box.height }).toEqual(sizes[appearance])
    const ratios = await glassTextContrast(card)
    for (const ratio of ratios) {
      expect(Number.isFinite(ratio)).toBe(true)
      expect(ratio).toBeGreaterThanOrEqual(4.5)
    }
    measurements[`${appearance} solid`] = ratios
    await page.getByRole('link', { name: 'Go to form controls' }).click()
    await expect(page).toHaveURL(/#form-controls$/)
    await expect(page.getByRole('textbox', { name: 'Preview label' })).toBeEnabled()
  }
  await testInfo.attach('glass-contrast', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' })
})
