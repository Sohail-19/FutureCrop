import { expect, test } from './fixtures'
import { apiOrigin } from './servers'
import { compatibleFixture, fixtureMarketResponse, marketStatusFixture } from '../tests/fixtures/market'

test('market reports, exact chart and report table preserve state across theme and language', async ({ page }) => {
  const requests: string[] = []
  await page.route(apiOrigin + '/api/v1/market/**', async (route) => {
    const url = new URL(route.request().url())
    const data = fixtureMarketResponse(url)
    if (data === null) return route.continue()
    requests.push(url.pathname)
    await route.fulfill({ json: data })
  })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/market')
  const latest = page.getByRole('region', { name: 'Latest mandi prices' })
  await expect(latest.getByRole('button', { name: /View report for Fixture Potato/ })).toBeVisible()
  await expect(latest.getByText('Price unit unverified', { exact: true }).filter({ visible: true })).toBeVisible()
  await latest.getByRole('button', { name: /View report for Fixture Onion/ }).focus()
  await page.keyboard.press('Enter')
  const details = page.getByRole('region', { name: 'Selected observation' })
  await expect(details.getByRole('heading')).toBeFocused()
  await details.getByRole('link', { name: 'Open matching history' }).click()
  const history = page.getByRole('region', { name: 'Historical price analysis' })
  await expect(history.getByText(/Local research data/)).toBeVisible()
  await expect(history.getByRole('combobox', { name: 'Exact market series' })).toHaveValue(compatibleFixture.series_id)
  await expect(history.locator('.recharts-surface')).toBeVisible()
  await history.locator('summary', { hasText: 'Reported prices table' }).click()
  await expect(history.getByRole('table').locator('tbody tr')).toHaveCount(2)
  await expect(history.getByText('Days without reports', { exact: true })).toBeVisible()
  const geometry = () => page.locator('.market-workspace > *').evaluateAll((nodes) =>
    nodes.map((node) => { const rect = node.getBoundingClientRect(); return [rect.width, rect.height] }))
  const count = requests.length
  const before = await geometry()
  const dark = page.getByRole('switch', { name: 'Dark mode' })
  const originallyDark = await dark.getAttribute('aria-checked')
  await dark.click()
  await expect(dark).toHaveAttribute('aria-checked', originallyDark === 'true' ? 'false' : 'true')
  const after = await geometry()
  expect(before.length).toBe(after.length)
  before.forEach(([width, height], i) => {
    expect(Math.abs(width - after[i][0])).toBeLessThanOrEqual(.6)
    expect(Math.abs(height - after[i][1])).toBeLessThanOrEqual(.6)
  })
  await page.getByRole('button', { name: 'हिंदी' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await expect(page.getByRole('combobox', { name: 'सटीक मंडी शृंखला' })).toHaveValue(compatibleFixture.series_id)
  await expect(page.getByRole('region', { name: 'चुनी हुई रिपोर्ट' })).toContainText('Fixture Onion')
  await expect(page.getByText('रिपोर्ट के बिना दिन', { exact: true })).toBeVisible()
  for (const width of [320, 393, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => page.evaluate(() => {
      const { scrollWidth } = document.documentElement
      if (scrollWidth <= Math.ceil(innerWidth)) return 'fits'
      const overflow = [...document.querySelectorAll('.market-workspace *')].filter((element) =>
        element.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map((element) => element.tagName + '.' + element.getAttribute('class'))
      return { innerWidth, scrollWidth, overflow }
    }), { message: `Market layout at ${width}px`, timeout: 3000 }).toBe('fits')
  }
  expect(requests).toHaveLength(count)
  expect(errors).toEqual([])
})

test('production-blocked history and disconnected daily feed render unavailable states', async ({ page }) => {
  const historyRequests: string[] = []
  await page.route(apiOrigin + '/api/v1/market/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/data/status')) return route.fulfill({ json: {
      ...marketStatusFixture, provider: 'unconfigured', snapshot_state: 'production_blocked', snapshot: null,
    } })
    if (path.endsWith('/series') || path.endsWith('/prices/history')) historyRequests.push(path)
    if (path.endsWith('/filters') || path.endsWith('/prices/latest')) return route.fulfill({ status: 503 })
    return route.continue()
  })
  await page.goto('/market')
  await expect(page.getByText('Public historical data unavailable', { exact: true })).toBeVisible()
  await expect(page.getByText(/An approved historical snapshot is not available/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Latest mandi prices' })).toContainText('The official daily feed is not configured')
  await expect(page.locator('.recharts-surface')).toHaveCount(0)
  expect(historyRequests).toEqual([])
})
