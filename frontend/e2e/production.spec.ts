import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { dashboard, expect, expectRegistry, modules, readiness, test } from './fixtures'
import { frontendDirectory, previewApi } from './servers'

const execute = promisify(execFile)
const observed: Record<string, unknown> = {
  '/health/ready': { status: 'ready' },
  '/api/v1/modules': { modules, total_planned_features: 64 },
  ...Object.fromEntries(modules.map((module) => [`/api/v1/${module.id}/status`, module])),
}

test.beforeEach(async ({ page, baseURL }) => {
  // The reserved HTTPS host never receives a real network request.
  await page.route(`${previewApi}/**`, async (route) => {
    const { pathname } = new URL(route.request().url())
    expect(observed[pathname], `Production requested an unexpected path: ${pathname}`).toBeDefined()
    await route.fulfill({ json: observed[pathname], headers: { 'access-control-allow-origin': baseURL ?? '' } })
  })
})

test('production refuses missing and insecure API URLs', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'futurecrop-invalid-build-'))
  try {
    for (const [url, message] of [['', /VITE_API_BASE_URL is required/], ['http://127.0.0.1:48001', /VITE_API_BASE_URL must use HTTPS/]] as const) {
      await expect(execute(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', temporary], {
        cwd: frontendDirectory, env: { ...process.env, NODE_ENV: 'production', VITE_API_BASE_URL: url }, timeout: 15_000,
      })).rejects.toThrow(message)
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
})

test('the built SPA shows fixture data and can refresh a nested route', async ({ page }) => {
  const discovery = page.waitForResponse(previewApi + '/api/v1/modules')
  await page.goto('/')
  await expect(readiness(page)).toHaveText('Backend foundation ready')
  await expectRegistry(page)
  expect((await discovery).status()).toBe(200)
  await dashboard(page).getByRole('link', { name: 'AgriWeather Intelligence' }).click()
  await expect(page.getByRole('main')).toContainText('23 planned features')
  await page.reload()
  await expect(page.getByRole('main', { name: 'AgriWeather Intelligence' })).toContainText('23 planned features')
})

test('production does not expose the development showcase', async ({ page }) => {
  await page.goto('/dev/design-system')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use sample label' })).toBeHidden()
})
