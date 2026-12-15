import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, setAppearance, test } from './fixtures'
import { mockBrowserSession } from './profileFixtures'
import { apiOrigin, devOrigin, frontendDirectory } from './servers'
import type { ChatReply, ConversationSummary, SavedTurn } from '../src/api/assistant'
import { assistantAvailability, sampleChatTime, savedWheatReply } from '../tests/fixtures/assistant'

const base = apiOrigin + '/api/v1/assistant'
const headers = {
  'access-control-allow-origin': devOrigin,
  'access-control-allow-methods': 'GET,POST,PATCH,DELETE',
  'access-control-allow-headers': 'authorization,content-type',
}
const out = join(frontendDirectory, 'test-results', 'phase-13.2-review')
const messages = {
  en: ['I grow wheat in Punjab.', 'What soil is suitable for it?'],
  hi: ['मैं पंजाब में गेहूँ उगाता हूँ।', 'इसके लिए कैसी मिट्टी अच्छी है?'],
}

function seed(language: 'en' | 'hi') {
  const answer = savedWheatReply(language)
  const context = { ...answer, status: 'context_updated', claims: [], citations: [],
    message: language === 'hi' ? 'ठीक है। आप इस फसल के बारे में क्या जानना चाहते हैं?' : 'Got it. What would you like to know about this crop?' } satisfies ChatReply
  const summary: ConversationSummary = { id: randomUUID(), title: answer.conversation_title ?? null,
    turn_count: 2, created_at: sampleChatTime, updated_at: sampleChatTime }
  const turns: SavedTurn[] = messages[language].map((question, index) => ({
    id: randomUUID(), question, answer: index ? answer : context, created_at: sampleChatTime, review_citations: [],
  }))
  return { summary, turns }
}

async function control(page: Page, withHistory = false) {
  await mockBrowserSession(page, true)
  const chats = withHistory ? [seed('en'), seed('hi')] : []
  const requests: Record<string, unknown>[] = []
  let historyReads = 0
  await page.route(base + '/chat/status', (route) => route.fulfill({ json: assistantAvailability, headers }))
  await page.route(base + '/conversations**', async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    const owned = req.headers().authorization === 'Bearer browser.fixture.token'
    expect(req.headers().authorization).toMatch(/^Bearer browser\.fixture\.(token|second)$/)
    const path = new URL(req.url()).pathname
    const id = path.split('/').at(-1)
    if (id === 'conversations' && req.method() === 'GET') {
      historyReads++
      return route.fulfill({ json: { items: owned ? chats.map(({ summary }) => summary) : [], next_after: null }, headers })
    }
    if (id === 'conversations' && req.method() === 'POST' && owned) {
      const summary = { id: randomUUID(), title: null, turn_count: 0, created_at: sampleChatTime, updated_at: sampleChatTime }
      chats.unshift({ summary, turns: [] })
      return route.fulfill({ status: 201, json: summary, headers })
    }
    const row = owned ? chats.find(({ summary }) => summary.id === id) : undefined
    if (!row) return route.fulfill({ status: 404, json: {}, headers })
    if (req.method() === 'GET') {
      historyReads++
      return route.fulfill({ json: { conversation: row.summary, turns: row.turns, next_before: null }, headers })
    }
    if (req.method() === 'PATCH') {
      row.summary.title = req.postDataJSON().title
      return route.fulfill({ json: row.summary, headers })
    }
    if (req.method() === 'DELETE') {
      chats.splice(chats.indexOf(row), 1)
      return route.fulfill({ json: { deleted: true }, headers })
    }
    return route.fulfill({ status: 405, json: {}, headers })
  })
  await page.route(base + '/chat', (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    const body = req.postDataJSON()
    requests.push(body)
    const answer = savedWheatReply(body.language === 'hi' ? 'hi' : 'en')
    const row = chats.find(({ summary }) => summary.id === body.conversation_id)
    if (row) {
      const turn: SavedTurn = { id: body.client_request_id, question: body.question, answer, created_at: sampleChatTime, review_citations: [] }
      row.turns.push(turn)
      row.summary.title = answer.conversation_title ?? row.summary.title
      row.summary.turn_count = row.turns.length
    }
    return route.fulfill({ json: row ? answer : { ...answer, persistence: 'temporary', context: null }, headers })
  })
  return { chats, requests, historyReads: () => historyReads }
}

async function openHistory(page: Page, name: string) {
  const disclosure = page.getByRole('button', { name })
  if (await disclosure.isVisible()) {
    await disclosure.focus()
    await disclosure.press('Enter')
    await expect(page.locator('[aria-controls=assistant-history]')).toHaveAttribute('aria-expanded', 'true')
  }
}

test('private history supports explicit saves, refresh, rename, account isolation, delete and temporary chat', async ({ page }) => {
  const fixture = await control(page)
  await page.goto('/assistant')
  await expect(page.getByRole('heading', { name: 'Private history' })).toBeVisible()
  await openHistory(page, 'Show history')
  await expect(page.getByText('No saved conversations yet.')).toBeVisible()
  await page.getByRole('button', { name: 'New saved chat' }).click()
  await expect(page.getByText('Saved to your private account')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Use my farm context' }).check()
  await page.getByRole('checkbox', { name: /18 or older/ }).check()
  await page.getByRole('textbox', { name: 'Your question' }).fill(messages.en[1])
  await page.getByRole('button', { name: 'Send question' }).click()
  await expect(page.getByText(savedWheatReply('en').claims[0].text)).toBeVisible()
  expect(fixture.requests[0]).toMatchObject({ conversation_id: fixture.chats[0].summary.id, use_farm_context: true })
  await expect(page.getByText('From your farm profile')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Private history' })).toBeVisible()
  await openHistory(page, 'Show history')
  await page.getByRole('button', { name: 'Wheat in Punjab' }).click()
  await expect(page.getByText(messages.en[1])).toBeVisible()
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Conversation title' }).fill('Punjab wheat notes')
  await page.getByRole('button', { name: 'Save title' }).click()
  await expect(page.getByRole('button', { name: 'Punjab wheat notes' })).toBeVisible()

  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'second-fixture-user' })))
  await openHistory(page, 'Show history')
  await expect(page.getByText('No saved conversations yet.')).toBeVisible()
  await expect(page.getByText(messages.en[1])).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'browser-fixture' })))
  await openHistory(page, 'Show history')
  await page.getByRole('button', { name: 'Punjab wheat notes' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click()
  await expect(page.getByText('No saved conversations yet.')).toBeVisible()
  await page.getByRole('checkbox', { name: /18 or older/ }).check()
  await page.getByRole('textbox', { name: 'Your question' }).fill('What is reference evapotranspiration?')
  await page.getByRole('button', { name: 'Send question' }).click()
  await expect(page.getByText(savedWheatReply('en').claims[0].text)).toBeVisible()
  expect(fixture.requests[1].conversation_id).toBeUndefined()
  expect(fixture.requests[1]).toMatchObject({ use_farm_context: false })
  expect(fixture.chats).toHaveLength(0)
})

test('review populated history, follow-up, citations and context across language and theme changes', async ({ page }, info) => {
  const fixture = await control(page, true)
  await page.goto('/assistant')
  await expect(page.getByRole('heading', { name: 'Private history' })).toBeVisible()
  const mobile = info.project.name.startsWith('mobile-')
  await openHistory(page, 'Show history')
  for (const language of ['en', 'hi'] as const) {
    if (language === 'hi') {
      const reads = fixture.historyReads()
      await page.getByRole('button', { name: 'हिंदी' }).click()
      await expect(page.getByRole('heading', { name: 'निजी बातचीत' })).toBeVisible()
      expect(fixture.historyReads()).toBe(reads)
    }
    const hi = language === 'hi'
    const appearance = mobile ? hi ? 'light' : 'dark' : hi ? 'dark' : 'light'
    await page.getByRole('button', { name: savedWheatReply(language).conversation_title! }).click()
    await expect(page.getByText(messages[language][1])).toBeVisible()
    const composer = page.getByRole('textbox', { name: hi ? 'आपका प्रश्न' : 'Your question' })
    const draft = hi ? 'इसमें आगे क्या जाँचूँ?' : 'What should I check next?'
    await composer.fill(draft)
    await page.getByRole('combobox', { name: hi ? 'उत्तर की भाषा' : 'Answer language' }).selectOption(language)
    await page.getByRole('checkbox', { name: hi ? 'मेरे खेत की जानकारी इस्तेमाल करें' : 'Use my farm context' }).check()
    await page.getByRole('button', { name: hi ? 'स्रोत 1' : 'Source 1', exact: true }).click()
    await expect(page.getByRole('link', { name: hi ? 'आधिकारिक स्रोत खोलें' : 'Open official source' })).toBeVisible()
    await expect(page.getByText(hi ? /पंजाब, भारत/ : /Punjab, India/)).toBeVisible()
    const reads = fixture.historyReads()
    await setAppearance(page.getByRole('switch', { name: hi ? 'गहरा मोड' : 'Dark mode' }), appearance)
    await expect(composer).toHaveValue(draft)
    expect(fixture.historyReads()).toBe(reads)
    expect(fixture.requests).toHaveLength(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
    if (['chromium', 'mobile-chromium'].includes(info.project.name)) {
      await mkdir(out, { recursive: true })
      await page.evaluate((notice) => {
        const marker = document.createElement('p')
        marker.textContent = notice
        marker.className = 'mb-3 rounded-control border border-line bg-surface px-4 py-2 text-sm font-semibold text-muted'
        marker.dataset.fixture = 'review'
        document.querySelector('main h1')?.closest('header')?.after(marker)
        window.scrollTo(0, 0)
      }, hi ? 'नियंत्रित परीक्षण बातचीत' : 'Controlled test conversation')
      await page.screenshot({ path: join(out, `${mobile ? 'mobile' : 'desktop'}-${language}-${appearance}.png`),
        fullPage: true, animations: 'disabled', scale: 'css' })
      await page.locator('[data-fixture=review]').evaluate((node) => node.remove())
    }
  }
})
