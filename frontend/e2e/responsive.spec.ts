import { dashboard, expect, expectRegistry, readiness, test } from './fixtures'

test('tablet and desktop widths fit, and short desktops can reach the full sidebar', async ({ page }) => {
  await page.goto('/')
  await expectRegistry(page)
  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(readiness(page)).toBeVisible()
    await expect(dashboard(page).getByRole('link', { name: 'Market Intelligence' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => ({
      viewport: window.innerWidth,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }))).toEqual({ viewport: width, overflow: false })
    const menu = page.getByRole('button', { name: 'Open navigation' })
    if (width < 1024) await expect(menu).toBeVisible()
    else await expect(menu).toBeHidden()
  }

  await page.setViewportSize({ width: 1024, height: 330 })
  const sidebar = page.getByRole('complementary')
  const assistant = sidebar.getByRole('link', { name: 'AI Farming Assistant' })
  await assistant.scrollIntoViewIfNeeded()
  expect(await sidebar.evaluate((element) => element.scrollHeight > element.clientHeight && element.scrollTop > 0)).toBe(true)
  await assistant.click()
  await expect(page.getByRole('main', { name: 'AI Farming Assistant' })).toContainText('11 planned features')
})
