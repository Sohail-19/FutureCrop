import { clickWorkspaceControl, expect, setAppearance, test } from './fixtures'
import { apiOrigin } from './servers'
import { compatibleFixture, fixtureMarketResponse, marketStatusFixture } from '../tests/fixtures/market'
import { approvedStatus, blockedStatus, decisionFixture, forecastFixture, seasonFixture } from '../tests/fixtures/marketAdvanced'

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
  await expect(details).toContainText('Fixture Southern Mandi · Fixture South District · Fixture South')
  await expect(details).toContainText('Verified price unit')
  await details.getByRole('link', { name: 'Open matching history' }).click()
  const history = page.getByRole('region', { name: 'Historical price analysis' })
  await expect(history.getByRole('heading', { name: 'Historical price analysis' })).toBeFocused()
  await expect(history.getByText(/Local research data/)).toBeVisible()
  await expect(history.getByRole('combobox', { name: 'Exact market series' })).toHaveValue(compatibleFixture.series_id)
  await expect(history.locator('.recharts-surface')).toBeVisible()
  await history.locator('summary', { hasText: 'Reported prices table' }).click()
  await expect(history.getByRole('table').locator('tbody tr')).toHaveCount(2)
  await expect(history.getByText('Days without reports', { exact: true })).toBeVisible()
  const lastMonth = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname.endsWith('/prices/history') && url.searchParams.get('start_date') === '2026-11-14'
  })
  await history.getByRole('button', { name: 'Last 30 days of coverage' }).click()
  const requested = new URL((await lastMonth).url()).searchParams
  expect(requested.get('end_date')).toBe('2026-12-13')
  expect(requested.get('series_id')).toBe(compatibleFixture.series_id)
  await expect(history.locator('.recharts-surface')).toBeVisible()
  const geometry = () => page.locator('.market-workspace > *').evaluateAll((nodes) =>
    nodes.map((node) => { const rect = node.getBoundingClientRect(); return [rect.width, rect.height] }))
  const count = requests.length
  const before = await geometry()
  const dark = page.getByRole('switch', { name: 'Dark mode' })
  const originallyDark = await dark.getAttribute('aria-checked')
  await clickWorkspaceControl(dark)
  await expect(dark).toHaveAttribute('aria-checked', originallyDark === 'true' ? 'false' : 'true')
  const after = await geometry()
  expect(before.length).toBe(after.length)
  before.forEach(([width, height], i) => {
    expect(Math.abs(width - after[i][0])).toBeLessThanOrEqual(.6)
    expect(Math.abs(height - after[i][1])).toBeLessThanOrEqual(.6)
  })
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await expect(page.getByRole('combobox', { name: 'सटीक मंडी शृंखला' })).toHaveValue(compatibleFixture.series_id)
  await expect(page.getByRole('region', { name: 'चुनी हुई रिपोर्ट' })).toContainText('Fixture Onion')
  await expect(page.getByRole('region', { name: 'ऐतिहासिक भाव का विश्लेषण' })
    .getByText('रिपोर्ट के बिना दिन', { exact: true })).toBeVisible()
  for (const width of [320, 393, 768, 1024, 1440]) {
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
  await expect(page.getByRole('region', { name: 'Market Insights' })).toContainText('Market evidence is unavailable')
  expect(historyRequests).toEqual([])
})

test('advanced market shows fixture uncertainty and seasonal evidence with accessible records', async ({ page }) => {
  await page.route(apiOrigin + '/api/v1/market/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/forecast/status')) return route.fulfill({ json: approvedStatus })
    if (url.pathname.endsWith('/forecast')) return route.fulfill({ json: forecastFixture })
    if (url.pathname.endsWith('/seasonality')) return route.fulfill({ json: seasonFixture })
    const result = fixtureMarketResponse(url)
    return result === null ? route.continue() : route.fulfill({ json: result })
  })
  await page.goto('/market')
  const forecast = page.getByRole('region', { name: 'Forecasts and uncertainty' })
  await expect(forecast.getByText('Lower prediction bound', { exact: true })).toBeVisible()
  await expect(forecast.getByText(/Observed coverage 82.5%/)).toBeVisible()
  const history = page.getByRole('region', { name: 'Historical price analysis' })
  await history.getByRole('combobox', { name: 'Exact market series' }).selectOption(compatibleFixture.series_id)
  const season = page.getByRole('region', { name: 'Seasonal price patterns' })
  await season.getByRole('button', { name: 'Load seasonal analysis' }).click()
  await expect(season.getByText(/Matched-year evidence covers 2 years/)).toBeVisible()
  await expect(season.locator('svg.recharts-surface')).toBeVisible()
  await season.locator('summary', { hasText: 'Monthly figures and price variability' }).click()
  await expect(season.locator('tbody tr')).toHaveCount(12)
  const seasonalInsight = page.locator('[data-insight-id="seasonal-evidence"]')
  const summary = seasonalInsight.locator('summary')
  await summary.focus()
  await expect(summary).toBeFocused()
  await summary.press('Enter')
  await expect(seasonalInsight).toHaveAttribute('open', '')
  await expect(seasonalInsight).toContainText('2023 and 2024')
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  await expect(seasonalInsight).toHaveAttribute('open', '')
  await page.evaluate(() => document.fonts.ready)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const theme = page.getByRole('switch')
  const geometry = () => page.locator('.market-workspace > *').evaluateAll((nodes) =>
    nodes.map((node) => { const rect = node.getBoundingClientRect(); return [rect.width, rect.height] }))
  for (const width of [320, 393, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= Math.ceil(innerWidth)),
      { message: `Advanced market layout at ${width}px` }).toBe(true)
    await setAppearance(theme, 'light')
    const light = await geometry()
    await setAppearance(theme, 'dark')
    const dark = await geometry()
    expect(dark.length).toBe(light.length)
    for (const [index, bounds] of light.entries()) {
      bounds.forEach((size, dimension) => expect(Math.abs(size - dark[index][dimension])).toBeLessThanOrEqual(.6))
    }
  }
})

test('financial tools keep manual results in both themes with forecasts blocked', async ({ page }) => {
  const requests: string[] = []
  await page.route(apiOrigin + '/api/v1/market/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url.pathname)
    if (url.pathname.endsWith('/forecast/status')) return route.fulfill({ json: blockedStatus })
    if (url.pathname.endsWith('/decision')) return route.fulfill({ json: decisionFixture(route.request().postDataJSON()) })
    const result = fixtureMarketResponse(url)
    return result === null ? route.continue() : route.fulfill({ json: result })
  })
  await page.goto('/market')
  const decision = page.getByRole('region', { name: 'Sell Now or Wait Advisor' })
  for (const [name, value] of [
    ['Current selling price (INR per quintal)', '2000'], ['Quantity available for sale (quintals)', '10'],
    ['Waiting storage expenses (INR)', '500'], ['Additional transport (INR)', '200'], ['Additional handling (INR)', '100'],
    ['Expected quantity loss (%)', '5'],
  ]) await decision.getByRole('textbox', { name, exact: true }).fill(value)
  await decision.getByRole('checkbox', { name: /confirm this price/ }).check()
  await decision.getByRole('button', { name: 'Calculate selling scenario' }).click()
  await expect(decision.getByText('2,189.47 INR / quintal', { exact: true })).toBeVisible()
  const insight = page.locator('[data-insight-id="manual-break-even"]')
  await expect(insight).toContainText('2,189.47')
  await insight.locator('summary').press('Enter')
  const profit = page.getByRole('region', { name: 'Profit and Expense Calculator' })
  for (const [name, value] of [['Crop name', 'Fixture crop'], ['Saleable harvest quantity', '500'],
    ['Expected or actual selling price (INR)', '2000'], ['Seed', '1000']]) {
    await profit.getByRole('textbox', { name, exact: true }).fill(value)
  }
  await profit.getByRole('combobox', { name: 'Harvest quantity unit' }).selectOption('kg')
  await profit.getByRole('combobox', { name: 'Selling price per confirmed unit' }).selectOption('quintal')
  const count = requests.length
  await profit.getByRole('button', { name: 'Calculate profit and costs' }).click()
  await expect(profit.getByText('9,000.00 INR', { exact: true })).toBeVisible()
  await profit.locator('summary', { hasText: 'How the calculations work' }).click()
  await clickWorkspaceControl(page.getByRole('switch', { name: 'Dark mode' }))
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  const translated = page.getByRole('region', { name: 'लाभ और खर्च कैलकुलेटर' })
  await expect(translated.getByText('9,000.00 INR', { exact: true })).toBeVisible()
  await expect(translated.locator('details', { hasText: 'गणना कैसे होती है' })).toHaveAttribute('open', '')
  await expect(insight).toHaveAttribute('open', '')
  expect(requests).toHaveLength(count)
  expect(requests.filter((path) => path.endsWith('/forecast'))).toHaveLength(0)
  await page.getByRole('textbox', { name: 'मात्रा का अनुमानित नुकसान (%)', exact: true }).fill('8')
  await expect(insight).toHaveCount(0)
})
