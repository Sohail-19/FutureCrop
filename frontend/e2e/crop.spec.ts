import { expect, setAppearance, test } from './fixtures'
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
  const ph = page.getByRole('textbox', { name: 'Laboratory soil pH' })
  await ph.fill('7.2')
  await page.getByRole('combobox', { name: 'Soil type or texture' }).selectOption('loamy')
  await page.getByRole('combobox', { name: 'Field drainage' }).selectOption('no')
  const received = page.waitForResponse((response) => response.url() === cropRoot + '/suitability' && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Assess suitability' }).click()
  const response = await received
  expect(response.status()).toBe(200)
  expect(await response.headerValue('access-control-allow-origin')).toBe(devOrigin)
  expect(await response.headerValue('cache-control')).toBe('no-store')
  expect((await response.json()).ranked_matches).toEqual([{ crop: 'wheat', score: 80 }])
  await expect(page.getByRole('region', { name: 'Ranked crop matches' })).toContainText('80 / 100')
  await expect(page.getByText('Production prediction unavailable')).toBeVisible()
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
  for (const width of viewport.width > 800 ? [1440, 768] : [393, 320]) {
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
  await page.getByRole('button', { name: 'हिंदी' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await expect(page.getByRole('textbox', { name: 'प्रयोगशाला में मापा मिट्टी का pH' })).toHaveValue('7.2')
  await expect(page.getByText(/6.5–7.5 की संदर्भ सीमा/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'क्रम में मेल खाने वाली फसलें' })).toContainText('80 / 100')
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
