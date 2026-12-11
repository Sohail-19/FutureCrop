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
  await expect(dashboard(page).getByRole('heading', { name: 'Planned modules' })).toBeFocused()
  await page.keyboard.press(nextControl)
  await expect(dashboard(page).getByRole('link', { name: 'AgriWeather Intelligence' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main', { name: 'AgriWeather Intelligence' })).toBeFocused()
})
