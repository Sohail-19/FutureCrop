import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page, TestInfo } from '@playwright/test'
import { isEvidenceList } from '../src/api/moduleEvidence'
import type { ModuleEvidence } from '../src/api/moduleEvidence'
import { clickWorkspaceControl, expect, setAppearance, test } from './fixtures'
import { mockBrowserSession } from './profileFixtures'
import { apiOrigin, devOrigin, frontendDirectory } from './servers'
import { assistantAvailability, assistantReply } from '../tests/fixtures/assistant'
import { fixtureMarketResponse } from '../tests/fixtures/market'
import english from '../src/i18n/locales/assistant.en.json' with { type: 'json' }

const root = apiOrigin + '/api/v1/assistant'
const headers = {
  'access-control-allow-origin': devOrigin, 'access-control-allow-methods': 'GET, POST',
  'access-control-allow-headers': 'authorization, content-type',
}
const base = {
  evidence_id: 'module-' + 'a'.repeat(32), status: 'available', observed_at: '2026-12-16',
  retrieved_at: '2026-12-16T00:45:00Z', valid_until: null, timezone: 'Asia/Kolkata', freshness: null,
} as const
const weather: ModuleEvidence = {
  ...base, operation: 'weather.forecast', title: 'Patna, Bihar · controlled forecast',
  sources: [{ name: 'Open-Meteo', url: 'https://open-meteo.com/' }],
  summary: 'Current conditions show 19.6 °C.',
  facts: [{ label: 'Temperature', value: '19.6', unit: '°C' },
    { label: '2026-12-16T06:15+05:30 · Rain probability', value: '20', unit: '%' }],
  limitations: ['Controlled verification data. Forecast conditions can change.'],
}
const scheme: ModuleEvidence = {
  ...base, evidence_id: 'module-' + 'b'.repeat(32), operation: 'schemes.catalog', title: 'Verified scheme catalog · controlled result',
  sources: [{ name: 'Official scheme source', url: 'https://pmkisan.gov.in/' }],
  facts: [{ label: 'Scheme name', value: 'PM-KISAN', unit: null }],
  limitations: ['Final screening and approval remain with the administering authority.'],
}
const observation: ModuleEvidence = {
  ...base, evidence_id: 'module-' + 'c'.repeat(32), operation: 'market.latest_prices',
  title: 'Fixture Potato · Fixture Mandi · controlled result', status: 'stale',
  sources: [{ name: 'Data.gov.in', url: 'https://www.data.gov.in/' }],
  facts: [{ label: 'Reported modal price', value: '1700.25', unit: null }],
  limitations: ['Controlled verification data. Price unit unverified.'],
}
async function capture(page: Page, info: TestInfo, name: string, surface: string) {
  if (process.env.FUTURECROP_CAPTURE_ASSISTANT_TOOLS !== '1' ||
      !['chromium', 'mobile-chromium'].includes(info.project.name)) return
  const path = join(frontendDirectory, 'test-results', 'phase-13.3-review')
  await mkdir(path, { recursive: true })
  const evidence = page.getByText(surface, { exact: true })
  await evidence.scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(path, name + '.png'), animations: 'disabled' })
}

test('assistant renders compact weather and scheme evidence across theme and account changes', async ({ page }, info) => {
  await mockBrowserSession(page, true)
  const recorded = process.env.FUTURECROP_WEATHER_REVIEW_RESPONSE
  const payload = recorded ? JSON.parse(await readFile(recorded, 'utf8')) : undefined
  const recordedResults: unknown = payload?.tool_results
  const snapshot = isEvidenceList(recordedResults) && recordedResults.find((item) =>
    item.operation === 'weather.forecast' && item.status === 'available')
  const displayedWeather = snapshot
    ? { ...snapshot, title: snapshot.title + ' · recorded live Open-Meteo forecast' }
    : weather
  const requests: { question: string; tools?: { weather_location?: string } }[] = []
  await page.route(root + '/conversations', (route) => route.fulfill({ json: { items: [], next_after: null }, headers }))
  await page.route(root + '/chat/status', (route) => route.fulfill({ json: assistantAvailability, headers }))
  await page.route(root + '/chat', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    const input = route.request().postDataJSON()
    requests.push(input)
    return route.fulfill({ headers, json: { ...assistantReply(), status: 'module_answer', message: null,
      claims: [], citations: [], tool_results: [input.question.includes('weather') ? displayedWeather : scheme] } })
  })
  const mobile = info.project.name.startsWith('mobile-')
  await page.goto('/assistant')
  if (mobile) await setAppearance(page.getByRole('switch', { name: 'Dark mode' }), 'dark')
  await page.getByRole('checkbox', { name: english.consent }).click()
  if (mobile) await page.getByRole('button', { name: 'Show history' }).click()
  await page.getByText('Add module details', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Weather city and state' }).fill('Patna, Bihar')
  if (mobile) await page.getByRole('button', { name: 'Hide history' }).click()
  const question = page.getByRole('textbox', { name: english.question })
  await question.fill('What is the weather forecast?')
  await question.press('Enter')
  const sources = page.getByText(english.sources, { exact: true })
  await expect(page.getByText(displayedWeather.summary!, { exact: true })).toBeVisible()
  await expect(page.getByText(displayedWeather.title, { exact: true })).toBeHidden()
  await sources.click()
  await expect(page.getByText(displayedWeather.title, { exact: true })).toBeVisible()
  expect(requests[0].tools?.weather_location).toBe('Patna, Bihar')
  if (!snapshot) {
    const summary = page.getByText(weather.summary!, { exact: true })
    await expect(summary).toBeVisible()
    await expect(page.getByText(/16 Dec 2026.*6:15.*Rain probability/)).toBeVisible()
    await expect(page.getByText('2026-12-16T06:15+05:30', { exact: false })).toHaveCount(0)
  }
  const reading = displayedWeather.facts[0]
  await expect(page.getByText(`${reading.value} ${reading.unit}`, { exact: true })).toBeVisible()
  if (info.project.name === 'chromium') await capture(page, info, 'assistant-weather', displayedWeather.title)
  if (mobile) await capture(page, info, 'assistant-mobile', displayedWeather.title)
  await clickWorkspaceControl(page.getByRole('switch', { name: 'Dark mode' }))
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  await expect(page.getByText('मौसम पूर्वानुमान · उपलब्ध', { exact: true })).toBeVisible()
  expect(requests).toHaveLength(1)
  await clickWorkspaceControl(page.getByRole('button', { name: 'English' }))
  await question.fill('Which scheme should I read about?')
  await question.press('Enter')
  await expect(page.getByText('These schemes match the reviewed catalog search.')).toBeVisible()
  await page.getByText(english.sources, { exact: true }).last().click()
  await expect(page.getByText(scheme.title, { exact: true })).toBeVisible()
  if (info.project.name === 'chromium') await capture(page, info, 'assistant-market-or-scheme', scheme.title)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'browser-second' })))
  await expect(page.getByText(scheme.title, { exact: true })).toHaveCount(0)
  await expect(page.getByText(displayedWeather.title, { exact: true })).toHaveCount(0)
})

test('market AI requires consent and clears results when the exact series or account changes', async ({ page }, info) => {
  await mockBrowserSession(page, true)
  let requests = 0
  await page.route(apiOrigin + '/api/v1/market/**', async (route) => {
    const result = fixtureMarketResponse(new URL(route.request().url()))
    return result === null ? route.continue() : route.fulfill({ json: result })
  })
  await page.route(root + '/market-insights', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    requests++
    expect(route.request().headers().authorization).toBe('Bearer browser.fixture.token')
    const input = route.request().postDataJSON()
    expect(input.privacy_acknowledged).toBe(true)
    expect(input.selection.series_id).toMatch(/^[a-f0-9]{64}$/)
    expect(Object.keys(input.selection).sort()).toEqual(
      ['commodity', 'district', 'grade', 'horizon_days', 'market', 'series_id', 'state', 'variety'].sort(),
    )
    return route.fulfill({ headers, json: {
      status: 'generated', reason: null, evidence: [observation], selected_evidence_ids: [observation.evidence_id],
    } })
  })
  await page.goto('/market')
  await page.getByRole('button', { name: /View report for Fixture Potato/ }).click()
  const generate = page.getByRole('button', { name: 'Generate AI insights' })
  await expect(generate).toBeDisabled()
  expect(requests).toBe(0)
  await page.getByRole('checkbox', { name: /18 or older/ }).click()
  await generate.click()
  await expect(page.getByText(observation.title, { exact: true })).toBeVisible()
  if (info.project.name === 'chromium') await capture(page, info, 'market-ai-insights', observation.title)
  await clickWorkspaceControl(page.getByRole('switch', { name: 'Dark mode' }))
  await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
  await expect(page.getByRole('heading', { name: 'AI-सहायता वाले मंडी विश्लेषण' })).toBeVisible()
  expect(requests).toBe(1)
  await clickWorkspaceControl(page.getByRole('button', { name: 'English' }))
  await page.getByRole('button', { name: /View report for Fixture Onion/ }).click()
  await expect(page.getByText(observation.title, { exact: true })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: null })))
  await expect(page.getByRole('link', { name: 'Sign in to generate insights' })).toHaveAttribute('href', '/login')
  expect(requests).toBe(1)
})

test('market AI distinguishes provider quota and waits before a manual retry', async ({ page }) => {
  await mockBrowserSession(page, true)
  await page.clock.install()
  await page.route(apiOrigin + '/api/v1/market/**', async (route) => {
    const result = fixtureMarketResponse(new URL(route.request().url()))
    return result === null ? route.continue() : route.fulfill({ json: result })
  })
  let attempts = 0
  await page.route(root + '/market-insights', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    attempts++
    return route.fulfill({ headers, json: attempts === 1
      ? { status: 'fallback', reason: 'quota', retry_after_seconds: 17, evidence: [observation], selected_evidence_ids: [] }
      : { status: 'generated', reason: null, evidence: [observation], selected_evidence_ids: [observation.evidence_id] },
    })
  })
  await page.goto('/market')
  await page.getByRole('button', { name: /View report for Fixture Potato/ }).click()
  await page.getByRole('checkbox', { name: /18 or older/ }).click()
  await page.getByRole('button', { name: 'Generate AI insights' }).click()
  await expect(page.getByText(/Gemini has reached its provider quota/)).toBeVisible()
  await expect(page.getByText(/You can still use the standard Market Insights above/)).toBeVisible()
  const retry = page.getByRole('button', { name: 'Retry AI insights' })
  await expect(retry).toBeDisabled()
  await page.clock.fastForward(17_000)
  await expect(retry).toBeEnabled()
  expect(attempts).toBe(1)
  await retry.click()
  await expect(page.getByText(observation.title, { exact: true })).toBeVisible()
  await expect(page.getByText(/Price unit unverified\. Comparisons/)).toBeVisible()
  expect(attempts).toBe(2)
})

test('acknowledgment is explicit and shared across Assistant and Market Insights for one account', async ({ page }) => {
  await mockBrowserSession(page, true)
  await page.route(root + '/chat/status', (route) => route.fulfill({ json: assistantAvailability, headers }))
  await page.route(root + '/conversations**', (route) => route.fulfill({ json: { items: [], next_after: null }, headers }))
  await page.route(apiOrigin + '/api/v1/market/**', async (route) => {
    const result = fixtureMarketResponse(new URL(route.request().url()))
    return result === null ? route.continue() : route.fulfill({ json: result })
  })
  await page.goto('/assistant')
  const checkbox = page.getByRole('checkbox', { name: english.consent })
  const disclosure = page.getByRole('button', { name: 'Before you send' })
  const terms = page.getByRole('link', { name: /Gemini API terms/i })
  await expect(checkbox).not.toBeChecked()
  await expect(terms).toBeHidden()
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  await disclosure.click()
  await expect(terms).toBeVisible()
  await disclosure.click()

  async function openMarket() {
    await page.goto('/market')
    await page.getByRole('button', { name: /View report for Fixture Potato/ }).click()
  }
  await openMarket()
  const generate = page.getByRole('button', { name: 'Generate AI insights' })
  await expect(generate).toBeDisabled()
  await checkbox.click()
  await expect(generate).toBeEnabled()
  await page.goto('/assistant')
  await expect(disclosure).toBeVisible()
  await expect(checkbox).toBeChecked()
  await expect(checkbox).toBeDisabled()
  await page.getByRole('textbox', { name: english.question }).fill('What soil suits wheat?')
  await expect(page.getByRole('button', { name: english.send })).toBeEnabled()
  await openMarket()
  await expect(generate).toBeEnabled()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'second-fixture-user' })))
  await expect(checkbox).not.toBeChecked()
  await expect(generate).toBeDisabled()
})
