import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import type { AnswerLanguage } from '../src/api/assistant'
import { clickWorkspaceControl, expect, setAppearance, test } from './fixtures'
import { mockBrowserSession } from './profileFixtures'
import { apiOrigin, devOrigin, frontendDirectory } from './servers'
import { assistantAvailability, assistantQuestion, assistantReply } from '../tests/fixtures/assistant'
import english from '../src/i18n/locales/assistant.en.json' with { type: 'json' }
import hindi from '../src/i18n/locales/assistant.hi.json' with { type: 'json' }

const review = join(frontendDirectory, 'test-results', 'phase-13.1-review')
const assistantUrl = apiOrigin + '/api/v1/assistant/chat'
const headers = {
  'access-control-allow-origin': devOrigin,
  'access-control-allow-methods': 'GET,POST,PATCH,DELETE',
  'access-control-allow-headers': 'authorization,content-type',
}

async function controlChat(page: Page, quotaFirst = false) {
  const questions: { question: string; language: AnswerLanguage }[] = []
  await page.route(apiOrigin + '/api/v1/assistant/conversations', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    return route.fulfill({ json: { items: [], next_after: null }, headers })
  })
  await page.route(assistantUrl + '/status', (route) => route.fulfill({ json: assistantAvailability, headers }))
  await page.route(assistantUrl, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    expect(route.request().headers().authorization).toMatch(/^Bearer browser\.fixture\.(token|second)$/)
    const input = route.request().postDataJSON()
    expect(input.privacy_acknowledged).toBe(true)
    questions.push(input)
    if (quotaFirst && questions.length === 1) return route.fulfill({
      status: 429, headers: { ...headers, 'access-control-expose-headers': 'Retry-After', 'retry-after': '2' }, json: {},
    })
    return route.fulfill({ json: assistantReply(input.language === 'hi' ? 'hi' : 'en'), headers })
  })
  return questions
}

test('controlled signed-in conversation preserves citations, draft and request count across theme and locale changes', async ({ page }, info) => {
  await mockBrowserSession(page, true)
  const questions = await controlChat(page)
  await page.goto('/assistant')
  await expect(page.getByRole('heading', { name: 'AI Farming Assistant' })).toBeVisible()
  await expect(page.getByRole('button', { name: english.send })).toBeDisabled()
  const checkbox = page.getByRole('checkbox', { name: english.consent })
  await expect(checkbox).toBeVisible()
  expect(await checkbox.evaluate((node) => {
    const composer = document.getElementById('assistant-question')
    return Boolean(composer && node.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_PRECEDING)
  })).toBe(true)
  await checkbox.click()
  const mobile = info.project.name.startsWith('mobile-')
  const captures = mobile ? { en: 'dark', hi: 'light' } : { en: 'light', hi: 'dark' }
  for (const language of ['en', 'hi'] as const) {
    if (language === 'hi') {
      await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
      if (mobile) await page.getByRole('button', { name: hindi.show_history }).click()
      await page.getByRole('button', { name: hindi.temporary }).click()
    }
    const labels = language === 'hi' ? hindi : english
    const composer = page.getByRole('textbox', { name: labels.question })
    const desired = captures[language]
    await page.getByRole('combobox', { name: labels.language }).selectOption(language)
    await composer.fill(assistantQuestion[language])
    await setAppearance(page.getByRole('switch', { name: language === 'hi' ? 'गहरा मोड' : 'Dark mode' }), desired)
    await expect(composer).toHaveValue(assistantQuestion[language])
    expect(questions).toHaveLength(language === 'en' ? 0 : 1)
    await composer.press('Enter')
    await expect(page.getByText(assistantReply(language).claims[0].text)).toBeVisible()
    await page.getByText(labels.sources, { exact: true }).click()
    await expect(page.getByRole('link', { name: new RegExp(labels.open_source) })).toHaveAttribute('href', assistantReply().citations[0].url)
    await expect(page.getByText(assistantReply().claims[0].limitations[0])).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
    if (process.env.FUTURECROP_CAPTURE_ASSISTANT_REVIEW === '1' && ['chromium', 'mobile-chromium'].includes(info.project.name)) {
      await mkdir(review, { recursive: true })
      await page.evaluate((notice) => {
        const line = document.createElement('p')
        line.className = 'rounded-control border border-line bg-surface px-4 py-2 text-sm font-semibold text-muted'
        line.textContent = notice
        document.querySelector('main h1')?.closest('header')?.after(line)
      }, language === 'hi' ? 'परीक्षण के लिए नियंत्रित उत्तर' : 'Controlled provider response for review')
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: join(review, `${mobile ? 'mobile' : 'desktop'}-${language}-${desired}.png`), fullPage: true, animations: 'disabled' })
      await page.getByText(/Controlled provider response for review|परीक्षण के लिए नियंत्रित उत्तर/).evaluate((node) => node.remove())
    }
  }
  expect(questions).toHaveLength(2)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'browser-second' })))
  await expect(page.getByText(assistantReply('hi').claims[0].text)).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: hindi.consent })).not.toBeChecked()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: null })))
  await expect(page.getByRole('heading', { name: hindi.sign_in_heading })).toBeVisible()
})

test('controlled quota failure preserves the question and manual retry recovers', async ({ page }) => {
  await mockBrowserSession(page, true)
  const questions = await controlChat(page, true)
  await page.goto('/assistant')
  const composer = page.getByRole('textbox', { name: english.question })
  await page.getByRole('checkbox', { name: english.consent }).click()
  await composer.fill(assistantQuestion.en)
  await page.getByRole('button', { name: english.send }).click()
  await expect(page.getByText(english.quota)).toBeVisible()
  await expect(composer).toHaveValue(assistantQuestion.en)
  const retry = page.getByRole('button', { name: english.retry_question })
  await expect(retry).toBeDisabled()
  await expect(retry).toBeEnabled()
  expect(questions).toHaveLength(1)
  await retry.click()
  await expect(page.getByText(assistantReply().claims[0].text)).toBeVisible()
  expect(questions).toHaveLength(2)
  await composer.fill(assistantQuestion.en)
  await composer.press('Enter')
  const transcript = page.getByRole('log')
  await expect(transcript.getByText(assistantReply().claims[0].text)).toHaveCount(2)
  expect(await transcript.evaluate((node) => getComputedStyle(node).overflowY)).toBe('visible')
})
