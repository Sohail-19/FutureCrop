import { clickWorkspaceControl, expect, setAppearance, test } from './fixtures'
import { apiOrigin, devOrigin } from './servers'

const cropRoot = apiOrigin + '/api/v1/crop'

test('assesses the documented Punjab example through real CORS in both themes and languages', async ({ page, request }) => {
  const approved = await request.fetch(cropRoot + '/suitability', { method: 'OPTIONS', headers: {
    Origin: devOrigin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type',
  } })
  expect(approved.status()).toBe(200)
  expect(approved.headers()['access-control-allow-methods']).toBe('POST')
  const denied = await request.fetch(cropRoot + '/predict', { method: 'OPTIONS', headers: {
    Origin: devOrigin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type',
  } })
  expect(denied.status()).toBe(400)

  const requests: string[] = []
  page.on('request', (sent) => { if (sent.url().startsWith(cropRoot)) requests.push(sent.url()) })
  await page.goto('/crop')
  await page.getByRole('combobox', { name: 'State', exact: true }).selectOption('Punjab')
  await page.getByRole('combobox', { name: 'Growing season' }).selectOption('rabi')
  await page.getByRole('combobox', { name: 'Planting month' }).selectOption('11')
  const ph = page.getByRole('textbox', { name: 'Laboratory soil pH' })
  await ph.fill('7')
  await page.getByRole('combobox', { name: 'Soil type or texture' }).selectOption('loamy')
  await page.getByRole('combobox', { name: 'Field drainage' }).selectOption('yes')
  const received = page.waitForResponse((response) => response.url() === cropRoot + '/suitability' && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Assess suitability' }).click()
  const response = await received
  expect(response.status()).toBe(200)
  expect(await response.headerValue('access-control-allow-origin')).toBe(devOrigin)
  expect(await response.headerValue('cache-control')).toBe('no-store')
  expect((await response.json()).ranked_matches).toEqual([{ crop: 'wheat', score: 100 }])
  const ranking = page.getByRole('region', { name: 'Ranked crop matches' })
  await expect(ranking).toContainText('100 / 100')
  await expect(ranking).toContainText('4 of 4 weighted factors checked')
  await expect(page.getByRole('heading', { name: 'Suitability assessment' })).toBeFocused()
  await page.getByRole('navigation', { name: 'Crop Intelligence sections' }).getByRole('link', { name: 'Compare crops' }).click()
  await expect(page.getByRole('heading', { name: 'Compare crops' })).toBeFocused()
  await expect(page.getByText('Production prediction unavailable')).toBeVisible()
  await page.getByText('Individual crop assessments', { exact: true }).click()
  await page.getByText('Explain Wheat assessment').press('Enter')
  await expect(page.getByText('Compare with the laboratory pH reference band 6.5–7.5.')).toBeVisible()
  const sent = requests.length
  const geometry = () => page.locator('#crop-fields, #crop-assessment-heading, #crop-matches, #crop-detail-heading, #crop-model-title')
    .evaluateAll((nodes) => nodes.flatMap((node) => {
      const box = node.getBoundingClientRect()
      return [box.x, box.y + window.scrollY, box.width, box.height]
    }))
  const viewport = page.viewportSize()!
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  for (const width of viewport.width > 800 ? [1440, 1024, 768] : [393, 320]) {
    await page.setViewportSize({ width, height: viewport.height })
    await page.evaluate(() => document.fonts.ready)
    await setAppearance(theme, 'light')
    const light = await geometry()
    await setAppearance(theme, 'dark')
    const dark = await geometry()
    expect(light.length).toBe(dark.length)
    expect(Math.max(...light.map((value, index) => Math.abs(dark[index] - value)))).toBeLessThanOrEqual(0.6)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await expect(page.getByRole('textbox', { name: 'प्रयोगशाला में मापा मिट्टी का pH' })).toHaveValue('7')
  await expect(page.getByText(/6.5–7.5 की संदर्भ सीमा/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'क्रम में मेल खाने वाली फसलें' })).toContainText('100 / 100')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width)
  expect(requests).toHaveLength(sent)
  expect(requests.filter((url) => url.endsWith('/suitability'))).toHaveLength(1)
  expect(requests.some((url) => url.endsWith('/predict'))).toBe(false)
})

test('shows individual scores when the backend reports different evidence coverage', async ({ page }) => {
  await page.goto('/crop')
  await page.getByRole('combobox', { name: 'State', exact: true }).selectOption('Tamil Nadu')
  await page.getByRole('combobox', { name: 'Planting month' }).selectOption('2')
  await page.getByRole('textbox', { name: 'Laboratory soil pH' }).fill('7')
  await page.getByRole('combobox', { name: 'Soil type or texture' }).selectOption('loamy')
  await page.getByRole('combobox', { name: 'Field drainage' }).selectOption('yes')
  const received = page.waitForResponse((response) => response.url() === cropRoot + '/suitability' && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Assess suitability' }).click()
  const result = await received
  expect(result.status()).toBe(200)
  expect(await result.json()).toMatchObject({ ranking_status: 'different_evidence_coverage', ranked_matches: [] })
  await expect(page.getByText('The scored crops use different evidence. Review each assessment on its own.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Ranked crop matches' })).toHaveCount(0)
  const individual = page.getByRole('region', { name: 'Individual crop assessments' })
  await expect(individual.getByRole('meter', { name: 'Suitability score for Sugarcane out of 100' })).toBeVisible()
})

test('screens soil, reviews fertilizer evidence and compares compatible and incompatible crop results', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
  await page.goto('/crop')
  await page.getByRole('combobox', { name: 'State', exact: true }).selectOption('Tamil Nadu')
  await page.getByRole('combobox', { name: 'Planting month' }).selectOption('2')
  await page.getByRole('textbox', { name: 'Laboratory soil pH' }).fill('7.3')
  await page.getByRole('combobox', { name: 'Soil type or texture' }).selectOption('loamy')
  await page.getByRole('combobox', { name: 'Field drainage' }).selectOption('yes')
  await page.getByRole('button', { name: 'Assess suitability' }).click()
  const comparison = page.getByRole('region', { name: 'Compare crops' })
  await comparison.getByRole('checkbox', { name: 'Maize', exact: true }).check()
  await comparison.getByRole('checkbox', { name: 'Cotton', exact: true }).check()
  await expect(comparison.getByRole('status')).toContainText('Comparable scores')
  await comparison.getByRole('checkbox', { name: 'Sugarcane', exact: true }).check()
  await expect(comparison.getByRole('status')).toContainText('different weighted factors')
  await expect(comparison.getByRole('checkbox', { name: 'Rice', exact: true })).toBeDisabled()
  const comparativeEvidence = comparison.getByText('Field checks and sources', { exact: true }).first()
  await comparison.getByRole('checkbox', { name: 'Sugarcane', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(comparativeEvidence).toBeFocused()
  await expect(comparativeEvidence).not.toHaveCSS('outline-style', 'none')
  await page.keyboard.press('Enter')

  await page.getByRole('combobox', { name: 'Laboratory pH method' }).selectOption('water_1_2')
  await page.getByText('Available N, P and K from a lab report (optional)').click()
  const nitrogen = page.getByRole('group', { name: 'Available nitrogen' })
  await nitrogen.getByRole('textbox').fill('260')
  for (const [label, value] of [['Reported unit', 'kg_ha'], ['Reporting basis', 'elemental'], ['Extraction method', 'alkaline_permanganate']]) {
    await nitrogen.getByRole('combobox', { name: label }).selectOption(value)
  }
  const soilResponse = page.waitForResponse((r) => r.url() === cropRoot + '/soil-health' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Analyze soil properties' }).click()
  const soil = await soilResponse
  expect(soil.status()).toBe(200)
  expect(await soil.headerValue('access-control-allow-origin')).toBe(devOrigin)
  const soilRegion = page.getByRole('region', { name: 'Soil health analysis' })
  await expect(soilRegion.getByText('Low for this reference')).toBeVisible()
  await expect(soilRegion.getByText('Alkaline', { exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: 'Crop for fertilizer guidance' }).selectOption('maize')
  await page.getByRole('combobox', { name: 'Growth stage' }).selectOption('pre_planting')
  const fertResponse = page.waitForResponse((r) => r.url() === cropRoot + '/fertilizer-advice' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Check fertilizer guidance' }).click()
  const fertilizer = await fertResponse
  expect(fertilizer.status()).toBe(200)
  expect(await fertilizer.json()).toMatchObject({ crop: 'maize', status: 'insufficient_information' })
  const fertilizerRegion = page.getByRole('region', { name: 'Fertilizer guidance' })
  await expect(fertilizerRegion.getByText(/Bring a compatible laboratory report/)).toBeVisible()

  const requests: string[] = []
  page.on('request', (r) => { if (r.url().startsWith(apiOrigin + '/api/v1/')) requests.push(r.url()) })
  await clickWorkspaceControl(page.getByRole('switch', { name: 'Dark mode' }))
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await expect(page.getByRole('region', { name: 'मिट्टी के स्वास्थ्य का आकलन' }).getByText('इस संदर्भ के अनुसार कम')).toBeVisible()
  const hindiComparison = page.getByRole('region', { name: 'फ़सलों की तुलना' })
  await expect(hindiComparison.getByRole('status')).toContainText('अलग-अलग भार')
  await expect(hindiComparison.getByRole('checkbox', { name: 'मक्का' })).toBeChecked()
  await expect(hindiComparison.getByText('खेत की जाँच और जानकारी के स्रोत').first().locator('..')).toHaveAttribute('open', '')
  await expect(page.getByText('कुछ सुविधाएँ उपलब्ध', { exact: true })).toBeVisible()
  const viewport = page.viewportSize()!
  for (const width of testInfo.project.name === 'chromium' ? [320, 393, 768, 1024, 1440] : [viewport.width]) {
    if (page.viewportSize()!.width !== width) await page.setViewportSize({ width, height: viewport.height })
    const geometry = await hindiComparison.evaluate(async (region) => {
      await document.fonts.ready
      return {
        width: document.documentElement.scrollWidth,
        smallestTarget: Math.min(...[...region.querySelectorAll('label, summary')].map((element) => element.getBoundingClientRect().height)),
      }
    })
    expect(geometry.width).toBe(width)
    expect(geometry.smallestTarget).toBeGreaterThanOrEqual(44)
  }
  expect(requests).toEqual([])
})
