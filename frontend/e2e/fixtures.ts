import { expect, test as base } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { apiOrigin, devOrigin, previewOrigin, recoveryApi, recoveryOrigin } from './servers'

const localOrigins = new Set([apiOrigin, devOrigin, previewOrigin, recoveryApi, recoveryOrigin])

export const test = base.extend<{ verifyBrowser: void }>({
  verifyBrowser: [async ({ context, page }, use) => {
    const externalOrigins: string[] = []
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await context.route(/^https?:/, async (route) => {
      const { origin } = new URL(route.request().url())
      if (localOrigins.has(origin)) {
        await route.continue()
      } else {
        externalOrigins.push(origin)
        await route.abort('blockedbyclient')
      }
    })
    await use()
    expect(externalOrigins, 'Unexpected external browser requests').toEqual([])
    expect(pageErrors, 'Uncaught browser errors').toEqual([])
  }, { auto: true }],
})

export { expect }

export async function withWorkspaceControls<T>(page: Page, action: () => Promise<T>) {
  const opener = page.locator('button[aria-controls="mobile-navigation"][aria-expanded="false"]')
  const opened = await opener.isVisible()
  if (opened) await opener.click()
  try {
    return await action()
  } finally {
    if (opened && await page.locator('#mobile-navigation[open]').isVisible()) await page.keyboard.press('Escape')
  }
}

export function clickWorkspaceControl(control: Locator) {
  return withWorkspaceControls(control.page(), () => control.click())
}

export async function setAppearance(toggle: Locator, appearance: string) {
  await withWorkspaceControls(toggle.page(), async () => {
    const checked = String(appearance === 'dark')
    if (await toggle.getAttribute('aria-checked') !== checked) await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', checked)
  })
}

// These are expected results for the current registry, not substitutes for live responses.
export const modules = [
  { id: 'crop', name: 'Crop Intelligence', status: 'partial', planned_features: 10 },
  { id: 'weather', name: 'AgriWeather Intelligence', status: 'available', planned_features: 23 },
  { id: 'market', name: 'Market Intelligence', status: 'partial', planned_features: 8 },
  { id: 'schemes', name: 'Government Schemes Advisor', status: 'partial', planned_features: 12 },
  { id: 'assistant', name: 'AI Farming Assistant', status: 'partial', planned_features: 11 },
] as const

export const readinessPath = '/health/ready'
export const registryPath = '/api/v1/modules'
export const schemeCatalogPath = '/api/v1/schemes/catalog'
export const modulePath = (id: string) => `/api/v1/${id}/status`
export const dashboard = (page: Page) => page.getByRole('main', { name: 'Dashboard' })
export const readiness = (page: Page) => page.locator('header:has([data-workspace-title]) [role="status"]')

export async function expectRegistry(page: Page, plannedFeatures = 64) {
  await expect(dashboard(page).locator('dl dd')).toHaveText(['5', String(plannedFeatures)])
  await expect(dashboard(page).locator('.module-link')).toHaveCount(5)
}
