import { expect, setAppearance, test } from './fixtures'
import { mockBrowserSession } from './profileFixtures'
import { apiOrigin, devOrigin } from './servers'
import { sampleFarm } from '../tests/fixtures/profiles'

const base = apiOrigin + '/api/v1/schemes'
const english = { workspace: 'Eligibility checker', directory: 'Scheme directory' }
const fixtureHeaders = {
  'access-control-allow-origin': devOrigin,
  'access-control-allow-headers': 'authorization',
  'access-control-allow-methods': 'GET',
}

test('actual scheme catalog supports central browsing, Hindi search, state filters and guest checks', async ({ page }) => {
  const assessments: unknown[] = []
  page.on('request', (request) => {
    if (request.url() === base + '/eligibility' && request.method() === 'POST') {
      expect(request.headers().authorization).toBeUndefined()
      assessments.push(request.postDataJSON())
    }
  })
  await page.goto('/schemes')
  const main = page.getByRole('main')
  await expect(main.getByText('No application window is confirmed open in this catalog.')).toBeVisible()
  const directory = page.getByRole('form', { name: english.directory })
  await page.getByRole('button', { name: 'Browse central schemes' }).click()
  await expect(directory.getByRole('combobox', { name: 'Scheme level' })).toHaveValue('central')
  await directory.getByRole('textbox').fill('PM-KISAN Samman')
  await directory.getByRole('button', { name: 'Apply filters' }).click()
  await page.getByRole('button', { name: 'View details for PM-KISAN Samman Nidhi' }).click()
  await expect(page.getByRole('heading', { name: 'Scheme details' })).toBeFocused()
  await page.getByRole('link', { name: 'Check this scheme' }).click()
  const form = page.getByRole('form', { name: english.workspace })
  const status = page.locator('[data-assessment-state]')
  const submit = form.getByRole('button', { name: 'Check eligibility' })
  const tenure = form.getByRole('combobox', { name: 'Land ownership or tenancy' })
  const taxpayer = form.getByRole('combobox', { name: /Did anyone in your farmer family/ })
  await expect(form.getByRole('combobox', { name: 'Farm state' })).toHaveCount(0)
  await submit.click()
  await expect(status).toHaveAttribute('data-assessment-state', 'more_information_required')
  await tenure.selectOption('owner')
  await taxpayer.selectOption('yes')
  await submit.click()
  await expect(status).toHaveAttribute('data-assessment-state', 'conditions_not_met')
  await taxpayer.selectOption('no')
  await expect(status).toHaveCount(0)
  await submit.click()
  await expect(status).toHaveAttribute('data-assessment-state', 'potentially_eligible')
  const disclosure = status.locator('summary', { hasText: 'View conditions and sources' })
  await disclosure.focus()
  await disclosure.press('Enter')
  await expect(status.getByText('Satisfied from your answers')).toBeVisible()
  expect(assessments).toEqual([
    { scheme_id: 'pm-kisan', facts: {} },
    { scheme_id: 'pm-kisan', facts: { land_tenure: 'owner', income_taxpayer: true } },
    { scheme_id: 'pm-kisan', facts: { land_tenure: 'owner', income_taxpayer: false } },
  ])
  await page.getByRole('button', { name: 'हिंदी' }).click()
  await setAppearance(page.getByRole('switch', { name: 'गहरा मोड' }), 'dark')
  await expect(status.getByRole('heading')).toHaveText('संभावित रूप से पात्र')
  await expect(status.locator('details')).toHaveAttribute('open', '')
  const hindi = page.getByRole('form', { name: 'योजना सूची' })
  await hindi.getByRole('textbox').fill('पीएम-किसान सम्मान')
  await hindi.getByRole('button', { name: 'फ़िल्टर लगाएँ' }).click()
  await expect(page.getByRole('button', { name: 'पीएम-किसान सम्मान निधि का विवरण देखें' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 393, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (width === 393 || width === 1440) {
      const geometry = () => page.locator('.scheme-metrics, .scheme-filter-grid, .scheme-workspace').evaluateAll((nodes) =>
        nodes.flatMap((node) => [node.getBoundingClientRect().width, node.getBoundingClientRect().height]))
      const dark = await geometry()
      await setAppearance(page.getByRole('switch', { name: 'गहरा मोड' }), 'light')
      const light = await geometry()
      expect(light).toHaveLength(dark.length)
      for (const [index, length] of light.entries()) expect(Math.abs(length - dark[index])).toBeLessThanOrEqual(.6)
      await setAppearance(page.getByRole('switch', { name: 'गहरा मोड' }), 'dark')
    }
  }
  await hindi.getByRole('button', { name: 'फ़िल्टर हटाएँ' }).click()
  await hindi.getByRole('combobox', { name: 'राज्य की योजना सूची' }).selectOption('MH')
  await hindi.getByRole('combobox', { name: 'श्रेणी' }).selectOption('mechanization')
  await hindi.getByRole('button', { name: 'फ़िल्टर लगाएँ' }).click()
  await page.getByRole('button', { name: 'महाराष्ट्र राज्य कृषि यंत्रीकरण योजना का विवरण देखें' }).click()
  await page.getByRole('link', { name: 'इस योजना की पात्रता जाँचें' }).click()
  const hindiForm = page.getByRole('form', { name: 'पात्रता जाँच' })
  await hindiForm.getByRole('combobox', { name: 'खेत का राज्य' }).selectOption('MH')
  await hindiForm.getByRole('button', { name: 'पात्रता जाँचें' }).click()
  await expect(hindiForm.getByRole('heading', { name: 'सरकारी सत्यापन ज़रूरी' })).toBeVisible()
})

test('controlled profile import preserves manual answers and pending or completed checks clear on owner changes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('futurecrop.language', 'en'))
  await mockBrowserSession(page, true)
  let farmReads = 0
  let privateWrites = 0
  let delayRead = false
  const gate = Promise.withResolvers<void>()
  await page.route(apiOrigin + '/api/v1/farm', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: fixtureHeaders })
    if (route.request().method() !== 'GET') privateWrites++
    else farmReads++
    if (delayRead) await gate.promise
    await route.fulfill({ json: sampleFarm, headers: fixtureHeaders }).catch(() => undefined)
  })
  await page.goto('/schemes')
  const workspace = page.getByRole('form', { name: english.workspace })
  await expect(workspace.getByRole('button', { name: 'Use saved profile' })).toBeEnabled()
  expect(farmReads).toBe(0)
  const region = workspace.getByRole('combobox', { name: 'Farm state' })
  await region.selectOption('MH')
  await workspace.getByRole('button', { name: 'Use saved profile' }).click()
  await expect(workspace.getByText('Saved plot area:', { exact: false })).toBeVisible()
  await expect(region).toHaveValue('MH')
  await expect(workspace.getByRole('textbox', { name: 'Total cultivable holding' })).toHaveValue('')
  await workspace.getByRole('button', { name: 'Use plot area as confirmed total holding' }).click()
  await expect(workspace.getByRole('textbox', { name: 'Total cultivable holding' })).toHaveValue('2')
  await expect(workspace.getByRole('combobox', { name: 'Area unit' })).toHaveValue('acre')
  const outgoing = page.waitForRequest((request) => request.url() === base + '/recommendations' && request.method() === 'POST')
  await workspace.getByRole('button', { name: 'Find schemes' }).click()
  const request = await outgoing
  expect(request.headers().authorization).toBeUndefined()
  expect(request.postDataJSON()).toEqual({ facts: { farm_state: 'MH', landholding: { amount: 2, unit: 'acre' } } })
  await expect(workspace.getByRole('heading', { name: 'Personalized scheme recommendations' })).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'second-owner' })))
  await expect(workspace.getByRole('heading', { name: 'Personalized scheme recommendations' })).toHaveCount(0)
  await expect(region).toHaveValue('')
  await expect(workspace.getByRole('textbox', { name: 'Total cultivable holding' })).toHaveValue('')
  delayRead = true
  try {
    const pending = page.waitForRequest((item) => item.url() === apiOrigin + '/api/v1/farm' && item.method() === 'GET')
    await workspace.getByRole('button', { name: 'Use saved profile' }).click()
    await pending
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: null })))
    gate.resolve()
    await expect(workspace.getByText(/Manual screening works without an account/)).toBeVisible()
    await expect(region).toHaveValue('')
    await expect(workspace.getByText(/Saved plot area/)).toHaveCount(0)
    expect(privateWrites).toBe(0)
  } finally {
    gate.resolve()
  }
})

test('editing an answer cancels a delayed eligibility result', async ({ page }) => {
  const gate = Promise.withResolvers<void>()
  const arrived = Promise.withResolvers<void>()
  let hold = true
  await page.route(base + '/eligibility', async (route) => {
    if (route.request().method() !== 'POST' || !hold) return route.continue()
    const response = await route.fetch()
    arrived.resolve()
    await gate.promise
    await route.fulfill({ response }).catch(() => undefined)
  })
  try {
    await page.goto('/schemes')
    const filters = page.getByRole('form', { name: english.directory })
    await filters.getByRole('textbox').fill('PM-KISAN Samman')
    await filters.getByRole('button', { name: 'Apply filters' }).click()
    await page.getByRole('button', { name: 'View details for PM-KISAN Samman Nidhi' }).click()
    await page.getByRole('link', { name: 'Check this scheme' }).click()
    const workspace = page.getByRole('form', { name: english.workspace })
    await workspace.getByRole('combobox', { name: 'Land ownership or tenancy' }).selectOption('owner')
    const tax = workspace.getByRole('combobox', { name: /Did anyone in your farmer family/ })
    await tax.selectOption('no')
    await workspace.getByRole('button', { name: 'Check eligibility' }).click()
    await arrived.promise
    await tax.selectOption('yes')
    const recheck = workspace.getByRole('button', { name: 'Check eligibility' })
    await expect(recheck).toBeEnabled()
    hold = false
    gate.resolve()
    await recheck.click()
    await expect(workspace.locator('[data-assessment-state]')).toHaveAttribute('data-assessment-state', 'conditions_not_met')
  } finally {
    gate.resolve()
  }
})
