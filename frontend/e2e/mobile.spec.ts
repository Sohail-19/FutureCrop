import { dashboard, expect, expectRegistry, readiness, test, setAppearance, withWorkspaceControls } from './fixtures'
import { expectShowcaseGeometry } from './componentChecks'

test('the mobile drawer and Dashboard cards share the canonical order with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expectRegistry(page)
  const menu = page.getByRole('button', { name: 'Open navigation' })
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const dialog = page.getByRole('dialog', { name: 'Navigation' })
  const cardPaths = ['/weather', '/crop', '/market', '/schemes', '/assistant']
  for (const appearance of ['light', 'dark']) {
    await setAppearance(theme, appearance)
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance)
    const cards = dashboard(page).locator('.module-link')
    expect(await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(cardPaths)
    await menu.click()
    const nav = dialog.getByRole('navigation', { name: 'Primary navigation' })
    expect(await nav.getByRole('link').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(['/', ...cardPaths])
    await expect(dialog).toHaveCSS('transition-duration', '0s')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(menu).toBeFocused()
  }
})

test('showcase controls and identical theme geometry fit both mobile widths', async ({ page }) => {
  await expectShowcaseGeometry(page, [320, 393])
})

test('the compact header and drawer controls fit at both mobile widths and keep theme geometry', async ({ page }) => {
  await page.goto('/')
  await expectRegistry(page)
  await page.evaluate(() => document.fonts.ready)
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const drawer = page.getByRole('button', { name: 'Open navigation' })
  const card = dashboard(page).getByRole('link', { name: 'Crop Intelligence' })
  for (const width of [320, 393]) {
    await page.setViewportSize({ width, height: 852 })
    await setAppearance(theme, 'light')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    const before = await card.boundingBox()
    await setAppearance(theme, 'dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const after = await card.boundingBox()
    expect(before).not.toBeNull()
    expect(after).not.toBeNull()
    if (before && after) {
      for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(before[key] - after[key])).toBeLessThan(0.6)
    }
    const header = await page.getByRole('banner', { name: 'Workspace' }).evaluate((element) => {
      const brand = element.querySelector('a')!.getBoundingClientRect()
      const title = element.querySelector('[data-workspace-title]')!.getBoundingClientRect()
      const menu = element.querySelector('button[aria-controls="mobile-navigation"]')!.getBoundingClientRect()
      return { overlaps: brand.right > title.left || title.right > menu.left, overflow: document.documentElement.scrollWidth > innerWidth,
        touchTarget: menu.height >= 44 && menu.width >= 44 }
    })
    expect(header).toEqual({ overlaps: false, overflow: false, touchTarget: true })
    await expect(theme).toBeHidden()
    await drawer.click()
    await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible()
    expect((await theme.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await page.getByRole('button', { name: 'Close navigation' }).click()
  }
})

test('both mobile widths fit the connected Dashboard', async ({ page }) => {
  await page.goto('/')
  await expectRegistry(page)
  for (const width of [393, 320]) {
    await page.setViewportSize({ width, height: 852 })
    await withWorkspaceControls(page, () => expect(readiness(page)).toBeVisible())
    await expect(dashboard(page).getByRole('link', { name: 'Crop Intelligence' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => ({
      viewport: window.innerWidth,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }))).toEqual({ viewport: width, overflow: false })
  }
})

test('drawer traps focus and dismisses with Escape, close button, and backdrop', async ({ page }) => {
  await page.goto('/')
  await expectRegistry(page)
  const opener = page.getByRole('button', { name: 'Open navigation' })
  const dialog = page.getByRole('dialog', { name: 'Navigation' })
  const close = dialog.getByRole('button', { name: 'Close navigation' })
  const last = dialog.getByRole('switch', { name: 'Dark mode' })
  const root = page.locator('html')

  await opener.click()
  await expect(close).toBeFocused()
  await expect(root).toHaveCSS('overflow-y', 'hidden')
  await page.keyboard.press('Shift+Tab')
  await expect(last).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
  await expect(root).not.toHaveCSS('overflow-y', 'hidden')

  await opener.click()
  await close.click()
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
  await opener.click()
  await expect(dialog).toBeVisible()
  const viewport = page.viewportSize()
  if (!viewport) throw new Error('The mobile project must define a viewport.')
  await page.touchscreen.tap(viewport.width - 6, 200)
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
  await expect(root).not.toHaveCSS('overflow-y', 'hidden')
})

test('drawer selection and browser history restore route focus and scrolling', async ({ page }) => {
  await page.goto('/')
  const opener = page.getByRole('button', { name: 'Open navigation' })
  const dialog = page.getByRole('dialog', { name: 'Navigation' })
  const root = page.locator('html')
  await opener.click()
  await dialog.getByRole('link', { name: 'Crop Intelligence' }).click()
  await expect(page.getByRole('main', { name: 'Crop Intelligence' })).toBeFocused()
  await expect(dialog).toBeHidden()
  await expect(root).not.toHaveCSS('overflow-y', 'hidden')
  await opener.click()
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dashboard(page)).toBeFocused()
  await expect(dialog).toBeHidden()
  await expect(root).not.toHaveCSS('overflow-y', 'hidden')
})

test('resizing an open drawer to desktop releases the scroll lock', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open navigation' }).click()
  const root = page.locator('html')
  await expect(root).toHaveCSS('overflow-y', 'hidden')
  await page.setViewportSize({ width: 1100, height: 852 })
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible()
  await expect(root).not.toHaveCSS('overflow-y', 'hidden')
  await expect(dashboard(page)).toBeFocused()
})
