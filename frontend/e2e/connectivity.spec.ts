import { dashboard, expect, expectRegistry, modulePath, modules, readiness, readinessPath, registryPath, schemeCatalogPath, test } from './fixtures'
import { apiOrigin, devOrigin } from './servers'

const statusLabels = { available: 'Available', partial: 'Partially available', planned: 'Planned' } as const

test('Dashboard reads the real registry and readiness without polling', async ({ page }) => {
  await page.clock.install()
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).origin === apiOrigin) requests.push(new URL(request.url()).pathname)
  })
  const healthResponse = page.waitForResponse(apiOrigin + readinessPath)
  const registryResponse = page.waitForResponse(apiOrigin + registryPath)
  await page.goto('/')
  await expect(dashboard(page).getByRole('heading', { level: 1 })).toHaveText('Intelligence for smarter farming.')
  await expect(readiness(page)).toHaveText('Backend foundation ready')
  await expectRegistry(page)

  const health = await healthResponse
  expect(health.status()).toBe(200)
  expect(await health.json()).toEqual({ status: 'ready' })
  const registry = await registryResponse
  expect(registry.status()).toBe(200)
  expect(await registry.headerValue('access-control-allow-origin')).toBe(devOrigin)
  expect(await registry.json()).toEqual({ modules, total_planned_features: 64 })
  for (const module of modules) {
    const card = dashboard(page).getByRole('link', { name: module.name })
    await expect(card).toHaveAttribute('href', `/${module.id}`)
    await expect(card.getByText(statusLabels[module.status], { exact: true })).toBeVisible()
    await expect(card).toContainText(`${module.planned_features} planned features`)
  }

  await page.clock.runFor(60_000)
  expect(requests.sort()).toEqual([registryPath, readinessPath, schemeCatalogPath].sort())
})

for (const module of modules) {
  test(`${module.id} renders its live backend status`, async ({ page }) => {
    const requestedModules: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.origin === apiOrigin && url.pathname === modulePath(module.id)) requestedModules.push(url.pathname)
    })
    const statusResponse = page.waitForResponse(apiOrigin + modulePath(module.id))
    await page.goto(`/${module.id}`)
    const main = page.getByRole('main', { name: module.name })
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(module.name)
    if (module.id === 'weather') {
      await expect(main.getByRole('heading', { name: 'Choose a location' })).toBeVisible()
      await expect(main.getByRole('heading', { name: 'Select a location to see the forecast' })).toBeVisible()
    } else if (module.id === 'crop') {
      await expect(main.getByRole('heading', { name: 'Field conditions', exact: true })).toBeVisible()
    } else if (module.id === 'market') {
      await expect(main.getByRole('heading', { name: 'Latest mandi prices', exact: true })).toBeVisible()
    } else if (module.id === 'schemes') {
      await expect(main.getByRole('heading', { name: 'Scheme directory', exact: true })).toBeVisible()
    } else {
      await expect(main.getByRole('heading', { name: 'Planned capabilities' })).toBeVisible()
      await expect(main.getByRole('listitem')).toHaveCount(3)
    }
    const status = main.locator('.module-intro').getByRole('status')
    await expect(status.getByText(statusLabels[module.status], { exact: true })).toBeVisible()
    await expect(status).toContainText(`${module.planned_features} planned features`)
    const response = await statusResponse
    expect(response.status()).toBe(200)
    expect(await response.json()).toEqual(module)
    expect(requestedModules).toEqual([modulePath(module.id)])
    await main.getByRole('link', { name: 'Back to Dashboard' }).click()
    await expectRegistry(page)
  })
}
