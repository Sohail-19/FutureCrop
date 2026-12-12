import { expect, test } from './fixtures'
import { apiOrigin, devOrigin } from './servers'

test('protected profile editor validates, saves and preserves input while changing themes', async ({ page }) => {
  // Isolated fixture modules. The test never initializes the real Firebase SDK or reads persisted user data.
  const javascript = 'application/javascript'
  await page.route('**/src/auth/config.ts*', (route) => route.fulfill({
    contentType: javascript,
    body: 'export const getFirebaseWebConfig = () => ({ fixture: true })',
  }))
  await page.route('**/src/auth/firebase.ts*', (route) => route.fulfill({
    contentType: javascript,
    body: `export function createAuthSession() {
      return { observe(onUser) {
        onUser({ uid: 'browser-fixture', getIdToken: async () => 'browser.fixture.token' })
        return () => {}
      } }
    }`,
  }))
  const writes: unknown[] = []
  await page.route(apiOrigin + '/api/v1/profile', async (route) => {
    const request = route.request()
    const headers = {
      'access-control-allow-origin': devOrigin,
      'access-control-allow-methods': 'GET, PUT',
      'access-control-allow-headers': 'authorization, content-type',
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    expect(request.headers().authorization).toBe('Bearer browser.fixture.token')
    if (request.method() === 'GET') return route.fulfill({ headers, contentType: 'application/json', body: 'null' })
    expect(request.method()).toBe('PUT')
    const draft = request.postDataJSON()
    writes.push(draft)
    return route.fulfill({
      headers, json: { ...draft, created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:01Z' },
    })
  })

  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto('/profile')
  const create = page.getByRole('button', { name: 'Create farmer profile' })
  await expect(create).toBeVisible()
  await create.click()
  const form = page.getByRole('form', { name: 'Farmer profile details' })
  await form.getByRole('button', { name: 'Save profile' }).click()
  expect(writes).toHaveLength(0)
  const name = form.getByRole('textbox', { name: 'Full name' })
  await name.fill('Browser fixture farmer')
  await form.getByRole('textbox', { name: /phone/i }).fill('+91 99999 00000')
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark')
  await expect(name).toHaveValue('Browser fixture farmer')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(393)
  await form.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('Farmer profile saved.')).toBeVisible()
  expect(writes).toEqual([{
    full_name: 'Browser fixture farmer', preferred_language: 'en', phone: '+91 99999 00000',
    state: null, district: null, years_farming: null,
  }])
  await page.getByRole('button', { name: 'Edit farmer profile' }).click()
  await expect(name).toHaveValue('Browser fixture farmer')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('Browser fixture farmer')).toBeVisible()
  expect(writes).toHaveLength(1)
})
