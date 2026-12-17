import { clickWorkspaceControl, expect, setAppearance, test, withWorkspaceControls } from './fixtures'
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
  await page.emulateMedia({ reducedMotion: 'reduce' })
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
  await directory.getByRole('searchbox').fill('PM-KISAN Samman')
  await directory.getByRole('button', { name: 'Apply filters' }).click()
  await page.getByRole('button', { name: 'View details for PM-KISAN Samman Nidhi' }).click()
  await expect(page.getByRole('heading', { name: 'Scheme details' })).toBeFocused()
  const detail = page.locator('#scheme-detail')
  const docs = detail.locator('summary', { hasText: 'Document checklist' })
  await docs.focus()
  await docs.press('Enter')
  const checkbox = detail.getByRole('checkbox').first()
  await checkbox.focus()
  await expect(checkbox).toBeFocused()
  expect(await checkbox.evaluate((input) => input.closest('label')?.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  await checkbox.press('Space')
  await expect(checkbox).toBeChecked()
  await expect(detail.getByText('1 of 2 listed items marked prepared')).toBeVisible()
  await detail.locator('summary', { hasText: 'Application guidance' }).click()
  await expect(detail.getByText(/Confirm current intake before applying/)).toBeVisible()
  await expect(detail.getByRole('link', { name: 'Official registration page' })).toHaveAttribute('href', 'https://www.pmkisan.gov.in/RegistrationFormupdated.aspx')
  await expect(detail.getByRole('link', { name: 'Official status page' })).toHaveAttribute('rel', 'noreferrer')
  await page.getByRole('link', { name: 'Check this scheme' }).click()
  await expect(page.getByRole('heading', { name: english.workspace })).toBeFocused()
  const form = page.getByRole('form', { name: english.workspace })
  const status = page.locator('[data-assessment-state]')
  const submit = form.getByRole('button', { name: 'Check eligibility' })
  const tenure = form.getByRole('combobox', { name: 'Land ownership or tenancy' })
  const taxpayer = form.getByRole('combobox', { name: /Did anyone in your farmer family/ })
  await expect(form.getByRole('combobox', { name: 'Farm state' })).toHaveCount(0)
  await submit.click()
  await expect(status).toHaveAttribute('data-assessment-state', 'more_information_required')
  await expect(form.getByRole('region', { name: 'Assessment results' })).toBeFocused()
  await tenure.selectOption('owner')
  await taxpayer.selectOption('yes')
  await submit.click()
  await expect(status).toHaveAttribute('data-assessment-state', 'conditions_not_met')
  await taxpayer.selectOption('no')
  await expect(status).toHaveCount(0)
  await submit.click()
  await expect(status).toHaveAttribute('data-assessment-state', 'official_verification_required')
  await expect(status.getByText(/Exclusions awaiting official confirmation/)).toBeVisible()
  const disclosure = status.locator('summary', { hasText: 'View conditions and sources' })
  await disclosure.focus()
  await disclosure.press('Enter')
  await expect(status.getByText('Satisfied from your answers')).toBeVisible()
  expect(assessments).toEqual([
    { scheme_id: 'pm-kisan', facts: {} },
    { scheme_id: 'pm-kisan', facts: { land_tenure: 'owner', income_taxpayer: true } },
    { scheme_id: 'pm-kisan', facts: { land_tenure: 'owner', income_taxpayer: false } },
  ])
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  await setAppearance(page.getByRole('switch', { name: 'गहरा मोड' }), 'dark')
  await expect(status.getByRole('heading')).toHaveText('सरकारी सत्यापन ज़रूरी')
  await expect(status.locator('details').first()).toHaveAttribute('open', '')
  await expect(checkbox).toBeChecked()
  await expect(detail.getByRole('link', { name: 'आधिकारिक पंजीकरण पेज' })).toBeVisible()
  const hindi = page.getByRole('form', { name: 'योजना सूची' })
  await hindi.getByRole('searchbox').fill('पीएम-किसान सम्मान')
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
  await clickWorkspaceControl(page.getByRole('button', { name: 'English' }))
  const englishFilters = page.getByRole('form', { name: english.directory })
  await englishFilters.getByRole('button', { name: 'Clear filters' }).click()
  await englishFilters.getByRole('combobox', { name: 'State directory' }).selectOption('UP')
  await englishFilters.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByText('No dedicated catalog entries for Uttar Pradesh')).toBeVisible()
  const central = page.getByRole('region', { name: 'Central schemes to review' })
  await expect(central.locator('.scheme-summary').first()).toBeVisible()
  await expect(central.locator('.scheme-summary').first()).toContainText('Central')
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
    await filters.getByRole('searchbox').fill('PM-KISAN Samman')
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

test('private bookmark actions preserve the public workspace and discard a delayed former owner response', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('futurecrop.language', 'en'))
  await mockBrowserSession(page, true)
  const saved = base + '/saved'
  const releaseUnavailable = Promise.withResolvers<void>()
  const gate = Promise.withResolvers<void>()
  const paused = Promise.withResolvers<void>()
  const book = {
    scheme_id: 'pm-kisan', saved_at: '2026-12-15T00:00:00Z', catalog_state: 'current',
    scheme: { name: { en: 'PM-KISAN Samman Nidhi', hi: 'पीएम-किसान सम्मान निधि' }, scope: 'central', status: 'active',
      last_verified: '2026-12-15', freshness: { checked_on: '2026-12-15', oldest_source_verification: '2026-12-15',
        review_due_on: '2027-03-15', information_review_required: false, application_status: 'unverified' } },
  }
  const headers = { ...fixtureHeaders, 'access-control-allow-methods': 'GET, PUT, DELETE' }
  let hasBookmark = false
  let failFirst = true
  let invalidOnce = true
  let delayFirstOwner = false
  let writes = 0
  let reads = 0
  await page.route(saved + '**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const isFirst = request.headers().authorization === 'Bearer browser.fixture.token'
    if (request.method() === 'GET') {
      reads++
      if (isFirst && failFirst) {
        failFirst = false
        await releaseUnavailable.promise
        return route.fulfill({ status: 503, json: {}, headers })
      }
      if (isFirst && invalidOnce) {
        invalidOnce = false
        return route.fulfill({ json: { items: [null], next_after: null }, headers })
      }
      if (isFirst && delayFirstOwner) {
        paused.resolve()
        await gate.promise
      }
      return route.fulfill({ json: { items: isFirst && hasBookmark ? [book] : [], next_after: null }, headers }).catch(() => undefined)
    }
    expect(isFirst).toBe(true)
    expect(request.postData()).toBeNull()
    writes++
    if (request.method() === 'PUT') {
      hasBookmark = true
      return route.fulfill({ json: book, headers })
    }
    hasBookmark = false
    return route.fulfill({ json: { deleted: true }, headers })
  })
  try {
    await page.goto('/schemes')
    const records = page.locator('section[aria-labelledby="saved-schemes"]')
    const search = page.getByRole('form', { name: english.directory })
    await search.getByRole('searchbox').fill('PM-KISAN Samman')
    await search.getByRole('button', { name: 'Apply filters' }).click()
    const directory = page.locator('.scheme-summary').filter({ hasText: 'PM-KISAN Samman Nidhi' })
    const detail = page.locator('#scheme-detail')
    const saveName = { name: 'Save PM-KISAN Samman Nidhi', exact: true }
    const save = directory.getByRole('button', saveName)
    const saveInDetail = detail.getByRole('button', saveName)
    await withWorkspaceControls(page, async () => {
      await expect(page.getByRole('link', { name: 'Account', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()
    })
    await directory.getByRole('button', { name: 'View details for PM-KISAN Samman Nidhi' }).click()
    await expect(save).toHaveAttribute('aria-busy', 'true')
    await expect(saveInDetail).toBeDisabled()
    releaseUnavailable.resolve()
    await expect(records.getByText(/Private bookmark storage is temporarily unavailable/)).toBeVisible()
    await expect(save).toBeDisabled()
    await expect(saveInDetail).toBeDisabled()
    await detail.getByRole('button', { name: 'Retry saved schemes' }).click()
    await expect(records.getByText('Saved schemes could not be loaded.')).toBeVisible()
    await expect(save).toBeDisabled()
    await expect(saveInDetail).toBeDisabled()
    await directory.getByRole('button', { name: 'Retry saved schemes' }).click()
    await expect(records.getByText(/No schemes saved yet/)).toBeVisible()
    await expect(save).toBeEnabled()
    await expect(saveInDetail).toBeEnabled()
    await expect(detail.getByText('Opening unverified', { exact: true })).toBeVisible()
    expect((await save.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await saveInDetail.click()
    await expect(records.getByRole('heading', { name: 'PM-KISAN Samman Nidhi' })).toBeVisible()
    await records.getByRole('button', { name: 'View details for PM-KISAN Samman Nidhi' }).click()
    await expect(detail.getByRole('button', { name: 'Remove bookmark for PM-KISAN Samman Nidhi' })).toBeVisible()
    const currentReads = reads
    await setAppearance(page.getByRole('switch', { name: 'Dark mode' }), 'dark')
    await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
    await expect(records.getByRole('heading', { name: 'पीएम-किसान सम्मान निधि' })).toBeVisible()
    await expect(detail.getByRole('button', { name: 'पीएम-किसान सम्मान निधि का बुकमार्क हटाएँ' })).toBeVisible()
    expect(reads).toBe(currentReads)
    await clickWorkspaceControl(page.getByRole('button', { name: 'English' }))
    await page.reload()
    await expect(records.getByRole('heading', { name: 'PM-KISAN Samman Nidhi' })).toBeVisible()
    await records.getByRole('button', { name: 'Remove bookmark for PM-KISAN Samman Nidhi' }).click()
    await expect(records.getByText(/No schemes saved yet/)).toBeVisible()
    expect(writes).toBe(2)

    delayFirstOwner = true
    hasBookmark = true
    await page.reload({ waitUntil: 'domcontentloaded' })
    await paused.promise
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'second-owner' })))
    await expect(records.getByText(/No schemes saved yet/)).toBeVisible()
    gate.resolve()
    await expect(records.getByRole('heading', { name: 'PM-KISAN Samman Nidhi' })).toHaveCount(0)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: null })))
    await expect(records.getByRole('link', { name: 'Sign in to save schemes' })).toBeVisible()
    const guestCard = page.locator('.scheme-summary').first()
    await expect(guestCard.getByRole('link', { name: 'Sign in to save schemes' })).toHaveAttribute('href', '/login')
    await guestCard.getByRole('button', { name: 'View details', exact: false }).click()
    await expect(detail.getByRole('link', { name: 'Sign in to save schemes' })).toBeVisible()
  } finally {
    releaseUnavailable.resolve()
    gate.resolve()
  }
})
