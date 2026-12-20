import { dashboard, expect, expectRegistry, test } from './fixtures'
import { apiOrigin } from './servers'

test('cards, sidebar, refresh, and history retain correct navigation and focus', async ({ page }) => {
  await page.goto('/')
  await expectRegistry(page)
  const sidebar = page.getByRole('navigation', { name: 'Primary navigation' })
  await expect(sidebar.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
  await dashboard(page).getByRole('link', { name: 'Crop Intelligence' }).click()
  await expect(page).toHaveURL(/\/crop$/)
  await expect(page).toHaveTitle('Crop Intelligence | FutureCrop')
  await expect(page.getByRole('main', { name: 'Crop Intelligence' })).toBeFocused()
  await expect(sidebar.getByRole('link', { name: 'Crop Intelligence' })).toHaveAttribute('aria-current', 'page')
  await sidebar.getByRole('link', { name: 'Market Intelligence' }).click()
  await expect(page.getByRole('main')).toContainText('Module information loaded.')
  await page.goBack()
  await expect(page.getByRole('main', { name: 'Crop Intelligence' })).toBeFocused()
  await expect(page.getByRole('main')).toContainText('Module information loaded.')
  await page.goForward()
  await expect(page).toHaveTitle('Market Intelligence | FutureCrop')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Market Intelligence' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Module information loaded.')
  await expect(sidebar.getByRole('link', { name: 'Market Intelligence' })).toHaveAttribute('aria-current', 'page')
})

test('an unknown frontend path provides a working way back', async ({ page }) => {
  await page.goto('/unknown-foundation-page')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await expect(page).toHaveTitle('Page not found | FutureCrop')
  await page.getByRole('link', { name: 'Back to Dashboard' }).click()
  await expectRegistry(page)
})

test('the development showcase works without calling the backend', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).origin === apiOrigin) requests.push(request.url())
  })
  await page.goto('/dev/design-system')
  await page.getByRole('button', { name: 'Use sample label' }).click()
  await page.getByRole('button', { name: 'Apply preview' }).click()
  await expect(page.getByText(/Preview updated: Example card/)).toBeVisible()
  expect(requests).toEqual([])
})
