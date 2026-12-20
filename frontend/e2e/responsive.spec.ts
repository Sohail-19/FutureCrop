import { dashboard, expect, expectRegistry, readiness, test, withWorkspaceControls } from './fixtures'

test('tablet and desktop widths fit, and short desktops can reach the full sidebar', async ({ page }) => {
  await page.goto('/')
  await expectRegistry(page)
  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await withWorkspaceControls(page, () => expect(readiness(page)).toBeVisible())
    await expect(dashboard(page).getByRole('link', { name: 'Market Intelligence' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => ({
      viewport: window.innerWidth,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }))).toEqual({ viewport: width, overflow: false })
    const menu = page.getByRole('button', { name: 'Open navigation' })
    if (width < 1024) await expect(menu).toBeVisible()
    else await expect(menu).toBeHidden()
  }

  await page.setViewportSize({ width: 1440, height: 600 })
  await page.evaluate(() => window.scrollTo(0, 350))
  await expect.poll(() => page.evaluate(() => ({
    scroll: window.scrollY,
    sidebarTop: document.querySelector('aside')?.getBoundingClientRect().top,
    headerTop: document.querySelector('header')?.getBoundingClientRect().top,
  }))).toEqual({ scroll: 350, sidebarTop: 0, headerTop: 0 })

  await page.setViewportSize({ width: 1024, height: 330 })
  const sidebar = page.getByRole('complementary')
  await expect(sidebar.locator('.sidebar-field')).toBeHidden()
  const assistant = sidebar.getByRole('link', { name: 'AI Farming Assistant' })
  await assistant.scrollIntoViewIfNeeded()
  expect(await sidebar.evaluate((element) => element.scrollHeight > element.clientHeight && element.scrollTop > 0)).toBe(true)
  await assistant.click()
  await expect(page.getByRole('main', { name: 'AI Farming Assistant' })).toContainText('Module information loaded.')
})
