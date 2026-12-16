import { dashboard, expect, expectRegistry, modulePath, modules, readiness, readinessPath, registryPath, test, setAppearance, withWorkspaceControls } from './fixtures'
import { apiOrigin, devOrigin } from './servers'

const cors = { 'access-control-allow-origin': devOrigin, 'access-control-expose-headers': 'X-Request-ID' }
const requestId = 'a1'.repeat(16)
const privateMarker = 'synthetic internal exception /private/fixture traceback'
const envelope = (code: string) => ({ error: { code, request_id: requestId, message: privateMarker } })
const discoveryError = (page: Parameters<typeof dashboard>[0]) => dashboard(page)
  .getByRole('status').filter({ hasText: 'Live module metadata unavailable' })

test('delayed discovery announces loading at 320px and restores actual counts', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 852 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const gate = Promise.withResolvers<void>()
  await page.route(apiOrigin + registryPath, async (route) => {
    await gate.promise
    await route.continue()
  })
  try {
    await page.goto('/')
    await withWorkspaceControls(page, () => expect(readiness(page)).toHaveText('Backend foundation ready'))
    await expect(dashboard(page).locator('[aria-labelledby=platform-overview-title]').getByRole('status')).toHaveText('Loading module metadata…')
    await expect(dashboard(page).locator('.module-link')).toHaveCount(5)
    await expect(dashboard(page).locator('dl')).toHaveAttribute('aria-busy', 'true')
    await expect(dashboard(page).locator('dl dd')).toHaveText(['', ''])
    await expect(dashboard(page).locator('dl [aria-hidden="true"]').first()).toHaveCSS('animation-name', 'none')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    gate.resolve()
  }
  await expectRegistry(page)
})

test('network failure leaves navigation available and one keyboard retry per attempt', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await page.emulateMedia({ colorScheme: 'light' })
  let requests = 0
  const gate = Promise.withResolvers<void>()
  await page.route(apiOrigin + registryPath, async (route) => {
    requests++
    if (requests === 1) await route.abort('failed')
    else {
      await gate.promise
      await route.continue()
    }
  })
  try {
    await page.goto('/')
    await expect(dashboard(page).getByText('Live module metadata unavailable')).toBeVisible()
    await expect(discoveryError(page)).toContainText('could not be reached')
    await expect(dashboard(page).getByText(/Reference/)).toBeHidden()
    await expect(dashboard(page).locator('dl')).toHaveCount(0)
    await expect(dashboard(page).locator('.module-link')).toHaveCount(5)
    const theme = page.getByRole('switch', { name: 'Dark mode' })
    await setAppearance(theme, 'dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(discoveryError(page)).toContainText('could not be reached')
    expect(requests).toBe(1)
    const retry = page.getByRole('button', { name: 'Retry module discovery' })
    await retry.focus()
    await expect(retry).toBeFocused()
    // Dispatch multiple activations within the same turn before React can replace the button.
    await retry.evaluate((button) => {
      const control = button as HTMLButtonElement
      control.addEventListener('keydown', () => { control.click(); control.click() }, { once: true })
    })
    await page.keyboard.press('Enter')
    await expect(dashboard(page).locator('[aria-labelledby=platform-overview-title]').getByRole('status')).toHaveText('Loading module metadata…')
    await expect.poll(() => requests).toBe(2)
    await setAppearance(theme, 'light')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(dashboard(page).locator('[aria-labelledby=platform-overview-title]').getByRole('status')).toHaveText('Loading module metadata…')
    expect(requests).toBe(2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    gate.resolve()
  }
  await expectRegistry(page)
  expect(requests).toBe(2)
})

for (const [label, body] of [
  ['invalid JSON', '{broken'],
  ['an invalid success shape', JSON.stringify({ modules: [], total_planned_features: 64 })],
]) {
  test(`${label} never renders fabricated registry counts`, async ({ page }) => {
    await page.route(apiOrigin + registryPath, (route) => route.fulfill({ status: 200, contentType: 'application/json', body, headers: cors }))
    await page.goto('/')
    await expect(discoveryError(page)).toContainText('unexpected response')
    await expect(dashboard(page).locator('dl')).toHaveCount(0)
    await expect(dashboard(page).locator('.module-link')).toHaveCount(5)
  })
}

test('valid metadata for the wrong module is rejected', async ({ page }) => {
  await page.route(apiOrigin + modulePath('crop'), (route) => route.fulfill({ json: modules[1], headers: cors }))
  await page.goto('/crop')
  const main = page.getByRole('main', { name: 'Crop Intelligence' })
  await expect(main.locator('.module-intro').getByRole('status')).toContainText('unexpected response')
  await expect(main.getByText('23 planned features')).toBeHidden()
  await expect(main.getByRole('heading', { name: 'Field conditions', exact: true })).toBeVisible()
})

test('recognized readiness 503 reports not ready with a safe reference', async ({ page }) => {
  await page.route(apiOrigin + readinessPath, (route) => route.fulfill({
    status: 503, json: envelope('SERVICE_UNAVAILABLE'), headers: { ...cors, 'X-Request-ID': requestId },
  }))
  await page.goto('/')
  await expect(readiness(page)).toContainText('Backend not ready')
  await expect(readiness(page)).toContainText(`Reference ${requestId}`)
  await expect(readiness(page)).not.toContainText(privateMarker)
  await expectRegistry(page)
})

for (const [status, code, copy] of [
  [404, 'NOT_FOUND', 'could not be found'],
  [422, 'VALIDATION_ERROR', 'rejected this request'],
  [500, 'INTERNAL_ERROR', 'could not load this information'],
  [503, 'SERVICE_UNAVAILABLE', 'temporarily unavailable'],
] as const) {
  test(`module HTTP ${status} shows safe copy and reference`, async ({ page }) => {
    await page.route(apiOrigin + modulePath('crop'), (route) => route.fulfill({
      status, json: envelope(code), headers: { ...cors, 'X-Request-ID': requestId },
    }))
    await page.goto('/crop')
    const main = page.getByRole('main')
    const alert = main.locator('.module-intro').getByRole('status')
    await expect(alert).toContainText(copy)
    await expect(alert).toContainText(`Reference ${requestId}`)
    await expect(main).not.toContainText(privateMarker)
    await expect(main.getByText('10 planned features')).toBeHidden()
  })
}

test('an in-flight module request hits the real 15-second client deadline', async ({ page }) => {
  const start = new Date('2026-01-01T12:00:00Z')
  await page.clock.install({ time: start })
  await page.clock.pauseAt(new Date(start.getTime() + 1_000))
  const gate = Promise.withResolvers<void>()
  const url = apiOrigin + modulePath('assistant')
  await page.route(url, async (route) => {
    await gate.promise
    await route.fulfill({ json: modules[4], headers: cors })
  })
  try {
    const started = page.waitForRequest(url)
    await page.goto('/assistant')
    await started
    const alert = page.locator('.module-intro').getByRole('status')
    await page.clock.runFor(14_999)
    await expect(alert).toHaveText('Loading module status…')
    await page.clock.runFor(1)
    await expect(alert).toContainText('took too long to respond')
    await expect(alert).not.toContainText('Reference')
  } finally {
    gate.resolve()
  }
})

test('rapid route changes cancel obsolete requests and discard late metadata', async ({ page }) => {
  const gate = Promise.withResolvers<void>()
  const delivered = Promise.withResolvers<void>()
  const oldUrl = apiOrigin + modulePath('crop')
  await page.route(oldUrl, async (route) => {
    await gate.promise
    try {
      await route.fulfill({ json: { ...modules[0], planned_features: 987 }, headers: cors })
    } finally {
      delivered.resolve()
    }
  })

  try {
    const started = page.waitForRequest(oldUrl)
    await page.goto('/crop')
    await started
    const cancelled = page.waitForEvent('requestfailed', { predicate: (request) => request.url() === oldUrl })
    await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'AgriWeather Intelligence' }).click()
    await expect(page.getByRole('main', { name: 'AgriWeather Intelligence' })).toContainText('23 planned features')
    expect((await cancelled).failure()?.errorText).toMatch(/abort|cancel/i)
    gate.resolve()
    await delivered.promise
    const main = page.getByRole('main', { name: 'AgriWeather Intelligence' })
    await expect(main).toContainText('23 planned features')
    await expect(main).not.toContainText(/987|Module status unavailable/)
  } finally {
    gate.resolve()
  }
})
