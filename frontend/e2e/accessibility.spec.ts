import { dashboard, expect, expectRegistry, readiness, test } from './fixtures'

test('keyboard skip link, landmarks and reduced motion work on the real Dashboard', async ({ page, browserName }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expectRegistry(page)
  const skip = page.getByRole('link', { name: 'Skip to content' })
  // WebKit on macOS uses Option-Tab to include links with its default keyboard settings.
  const nextControl = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  await page.keyboard.press(nextControl)
  await expect(skip).toBeFocused()
  expect(await skip.evaluate((link) => {
    const style = getComputedStyle(link)
    return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
  })).toBe(true)
  await page.keyboard.press('Enter')
  await expect(dashboard(page)).toBeFocused()
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' })
  await expect(navigation.getByRole('link', { name: 'Dashboard' })).toBeVisible()
  await expect(navigation.getByRole('link', { name: 'Dashboard' })).toHaveCSS('transition-duration', '0s')
  await expect(readiness(page)).toHaveAttribute('aria-atomic', 'true')
  await page.keyboard.press(nextControl)
  await expect(dashboard(page).getByRole('button', { name: 'Explore modules' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dashboard(page).getByRole('heading', { name: 'Modules' })).toBeFocused()
  await page.keyboard.press(nextControl)
  await expect(dashboard(page).getByRole('link', { name: 'AgriWeather Intelligence' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main', { name: 'AgriWeather Intelligence' })).toBeFocused()
})

test('short mobile reflow and doubled root text retain readable layouts and controls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expectRegistry(page)
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const opener = page.getByRole('button', { name: 'Open navigation' })
  const drawer = page.getByRole('dialog', { name: 'Navigation' })
  const expectReflow = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth))
    expect((await opener.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await opener.click()
    await expect(drawer.getByRole('button', { name: 'Close navigation' })).toBeFocused()
    expect((await theme.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await drawer.getByRole('link', { name: 'AI Farming Assistant' }).scrollIntoViewIfNeeded()
    await expect(drawer.getByRole('link', { name: 'Government Schemes Advisor' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(opener).toBeFocused()
    await expect(page.locator('.dashboard-hero-art img')).toBeVisible()
  }
  await expectReflow()
  await page.setViewportSize({ width: 640, height: 800 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  await expectReflow()
  await page.getByRole('button', { name: 'Explore modules' }).click()
  await expect(page.getByRole('heading', { name: 'Modules' })).toBeFocused()
})
