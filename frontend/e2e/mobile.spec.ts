import { dashboard, expect, expectRegistry, readiness, test } from './fixtures'

test('both mobile widths fit the connected Dashboard', async ({ page }) => {
  await page.goto('/')
  await expectRegistry(page)
  for (const width of [393, 320]) {
    await page.setViewportSize({ width, height: 852 })
    await expect(readiness(page)).toBeVisible()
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
  const last = dialog.getByRole('link', { name: 'AI Farming Assistant' })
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
